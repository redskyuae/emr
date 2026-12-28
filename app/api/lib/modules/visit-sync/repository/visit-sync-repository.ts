import { and, asc, desc, eq, lte, or, sql } from 'drizzle-orm';

import { db } from '@/app/db';
import { admitSource as admitSourceTable } from '@/app/db/schema/admit-source';
import { doctor as doctorTable } from '@/app/db/schema/doctor';
import { parkedSourceVisit as parkedSourceVisitTable } from '@/app/db/schema/parked-source-visit';
import { patient as patientTable } from '@/app/db/schema/patient';
import { visit as visitTable } from '@/app/db/schema/visit';
import { visitType as visitTypeTable } from '@/app/db/schema/visit-type';
import { appointmentStatusSyncRepository } from '../../appointment/repository/appointment-status-sync-repository';
import { patientTreatmentPlanRepository } from '../../patient-treatment-plan/repository/patient-treatment-plan-repository';
import { allocateQueueToken, allocateVisitNumber } from '../../visit/repository/visit-repository';
import type { SourceStamp } from '../../source-sync/schemas/source-sync-schema';
import type { VisitStatus } from '../../visit/schemas/visit-schema';
import type { ParkedVisit, SyncedVisit, SyncedVisitValues } from '../schemas/visit-sync-schema';

// A message only lands when it is newer than what the Visit already holds: a higher
// sourceVersion, or the same version with different content (a deleted row needs a higher
// version, as isStaleChange explains). Checking it in the UPDATE
// itself means two subscribers racing on one Source Visit cannot roll it backwards.
function isNewerThanStored(stamp: SourceStamp) {
  return sql`(
    ${visitTable.sourceVersion} is null
    or ${visitTable.sourceVersion} < ${stamp.sourceVersion}
    or (${visitTable.sourceVersion} = ${stamp.sourceVersion}
      and not ${visitTable.isDeleted}
      and ${visitTable.sourceHash} is distinct from ${stamp.sourceHash})
  )`;
}

function sourceColumns(stamp: SourceStamp) {
  return { sourceVersion: stamp.sourceVersion, sourceHash: stamp.sourceHash };
}

async function findVisitBySourceId(
  tenantId: string,
  sourceId: number
): Promise<SyncedVisit | undefined> {
  const [row] = await db
    .select({
      id: visitTable.id,
      status: visitTable.status,
      doctorId: visitTable.doctorId,
      visitDate: visitTable.visitDate,
      isDeleted: visitTable.isDeleted,
      sourceHash: visitTable.sourceHash,
      completedAt: visitTable.completedAt,
      cancelledAt: visitTable.cancelledAt,
      checkedInAt: visitTable.checkedInAt,
      sourceVersion: visitTable.sourceVersion,
      consultationStartedAt: visitTable.consultationStartedAt,
    })
    .from(visitTable)
    .where(and(eq(visitTable.tenantId, tenantId), eq(visitTable.sourceId, sourceId)))
    .limit(1);

  return row ? { ...row, status: row.status as VisitStatus } : undefined;
}

async function findPatientIdBySourceId(
  tenantId: string,
  patientSourceId: number
): Promise<number | undefined> {
  const [row] = await db
    .select({ id: patientTable.id })
    .from(patientTable)
    .where(
      and(
        eq(patientTable.tenantId, tenantId),
        eq(patientTable.sourceId, patientSourceId),
        eq(patientTable.isDeleted, false)
      )
    )
    .limit(1);

  return row?.id;
}

async function findPatientIdByMrn(tenantId: string, mrn: string): Promise<number | undefined> {
  const [row] = await db
    .select({ id: patientTable.id })
    .from(patientTable)
    .where(
      and(
        eq(patientTable.tenantId, tenantId),
        eq(sql`lower(${patientTable.mrn})`, mrn.toLowerCase()),
        eq(patientTable.isDeleted, false)
      )
    )
    .limit(1);

  return row?.id;
}

async function findDoctorIdByRegistrationNumber(
  tenantId: string,
  registrationNumber: string
): Promise<number | undefined> {
  const [row] = await db
    .select({ id: doctorTable.id })
    .from(doctorTable)
    .where(
      and(
        eq(doctorTable.tenantId, tenantId),
        eq(sql`lower(${doctorTable.registrationNumber})`, registrationNumber.toLowerCase()),
        eq(doctorTable.isDeleted, false)
      )
    )
    .limit(1);

  return row?.id;
}

// A code match beats a name match, so a Source value equal to one VisitType's code and
// another's name resolves to the code, which Tenants treat as the stable key.
async function findVisitTypeByCodeOrName(
  tenantId: string,
  value: string
): Promise<{ id: number; code: string } | undefined> {
  const key = value.toLowerCase();
  const codeMatches = sql`lower(${visitTypeTable.code}) = ${key}`;
  const [row] = await db
    .select({ id: visitTypeTable.id, code: visitTypeTable.code })
    .from(visitTypeTable)
    .where(
      and(
        eq(visitTypeTable.tenantId, tenantId),
        eq(visitTypeTable.isDeleted, false),
        or(codeMatches, eq(sql`lower(${visitTypeTable.name})`, key))
      )
    )
    .orderBy(desc(codeMatches))
    .limit(1);

  return row;
}

async function findAdmitSourceIdByCodeOrName(
  tenantId: string,
  value: string
): Promise<number | undefined> {
  const key = value.toLowerCase();
  const codeMatches = sql`lower(${admitSourceTable.code}) = ${key}`;
  const [row] = await db
    .select({ id: admitSourceTable.id })
    .from(admitSourceTable)
    .where(
      and(
        eq(admitSourceTable.tenantId, tenantId),
        eq(admitSourceTable.isDeleted, false),
        or(codeMatches, eq(sql`lower(${admitSourceTable.name})`, key))
      )
    )
    .orderBy(desc(codeMatches))
    .limit(1);

  return row?.id;
}

async function createSyncedVisit(
  tenantId: string,
  stamp: SourceStamp,
  values: SyncedVisitValues
): Promise<number> {
  return db.transaction(async (tx) => {
    const visitNumber = await allocateVisitNumber(tx, tenantId);
    const queueToken = await allocateQueueToken(tx, {
      tenantId,
      doctorId: values.doctorId,
      visitDate: values.visitDate,
    });

    const [created] = await tx
      .insert(visitTable)
      .values({
        ...values,
        tenantId,
        queueToken,
        visitNumber,
        sourceId: stamp.sourceId,
        ...sourceColumns(stamp),
      })
      .returning({ id: visitTable.id });

    return created.id;
  });
}

/**
 * Writes the Source Visit over its Visit. `stale` means a newer message already reached it;
 * `status-changed` means the EMR moved the Visit on after `expectedStatus` was read, so the
 * values were worked out from a status it no longer has and nothing is written.
 */
async function updateSyncedVisit(
  tenantId: string,
  visitId: number,
  stamp: SourceStamp,
  values: SyncedVisitValues,
  expectedStatus: VisitStatus,
  reallocateQueueToken: boolean
): Promise<'updated' | 'stale' | 'status-changed'> {
  return db.transaction(async (tx) => {
    // Locks the Visit so no Visit transition lands between this check and the write.
    const [current] = await tx
      .select({ status: visitTable.status })
      .from(visitTable)
      .where(and(eq(visitTable.id, visitId), eq(visitTable.tenantId, tenantId)))
      .for('update');

    if (current && current.status !== expectedStatus) {
      return 'status-changed';
    }

    const queueToken = reallocateQueueToken
      ? await allocateQueueToken(tx, {
          tenantId,
          doctorId: values.doctorId,
          visitDate: values.visitDate,
        })
      : undefined;

    const [updated] = await tx
      .update(visitTable)
      .set({
        ...values,
        ...sourceColumns(stamp),
        ...(queueToken === undefined ? {} : { queueToken }),
        deletedOn: null,
        isDeleted: false,
        modifiedOn: new Date(),
      })
      .where(
        and(eq(visitTable.id, visitId), eq(visitTable.tenantId, tenantId), isNewerThanStored(stamp))
      )
      .returning({ id: visitTable.id });

    if (!updated) {
      return 'stale';
    }

    if (values.status === 'COMPLETED' || values.status === 'CANCELLED') {
      await appointmentStatusSyncRepository.lockAppointmentsForSessions(tx, tenantId, {
        visitId,
      });
    }

    // Treatment Sessions started in the Visit finish with it, or return to pending when it is
    // cancelled, exactly as a Visit transition in the EMR does.
    if (values.status === 'COMPLETED') {
      await patientTreatmentPlanRepository.completeStartedSessionsForVisit(visitId, tenantId, tx);
    } else if (values.status === 'CANCELLED') {
      await patientTreatmentPlanRepository.releaseStartedSessionsForVisit(visitId, tenantId, tx);
    }

    return 'updated';
  });
}

/** Soft-deletes the Visit; returns false when a newer message already reached it. */
async function deleteSyncedVisit(
  tenantId: string,
  visitId: number,
  stamp: SourceStamp
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const now = new Date();
    const [removed] = await tx
      .update(visitTable)
      .set({
        ...sourceColumns(stamp),
        isDeleted: true,
        modifiedOn: now,
        deletedOn: sql`coalesce(${visitTable.deletedOn}, ${now})`,
      })
      .where(
        and(eq(visitTable.id, visitId), eq(visitTable.tenantId, tenantId), isNewerThanStored(stamp))
      )
      .returning({ id: visitTable.id });

    if (!removed) {
      return false;
    }

    // A deleted Visit must not keep a Treatment Session started, exactly as deleting one here does.
    await appointmentStatusSyncRepository.lockAppointmentsForSessions(tx, tenantId, {
      visitId,
    });
    await patientTreatmentPlanRepository.releaseStartedSessionsForVisit(visitId, tenantId, tx);

    return true;
  });
}

/**
 * Holds a Source Visit until its Patient arrives. A newer message for the same Source Visit
 * replaces the parked one; an older or repeated one leaves it as it is.
 */
async function parkVisit(tenantId: string, parked: ParkedVisit): Promise<void> {
  const { stamp } = parked;

  await db
    .insert(parkedSourceVisitTable)
    .values({
      tenantId,
      mrn: parked.mrn,
      message: parked.message,
      sourceId: stamp.sourceId,
      sourceHash: stamp.sourceHash,
      sourceVersion: stamp.sourceVersion,
      patientSourceId: parked.patientSourceId,
    })
    .onConflictDoUpdate({
      target: [parkedSourceVisitTable.tenantId, parkedSourceVisitTable.sourceId],
      set: {
        mrn: parked.mrn,
        parkedOn: new Date(),
        message: parked.message,
        sourceHash: stamp.sourceHash,
        sourceVersion: stamp.sourceVersion,
        patientSourceId: parked.patientSourceId,
      },
      setWhere: sql`${parkedSourceVisitTable.sourceVersion} < ${stamp.sourceVersion}
        or (${parkedSourceVisitTable.sourceVersion} = ${stamp.sourceVersion}
          and ${parkedSourceVisitTable.sourceHash} <> ${stamp.sourceHash})`,
    });
}

/** The parked Source Visits waiting for a Patient, matched by its source id or its MRN. */
async function findParkedVisitsForPatient(
  tenantId: string,
  patientSourceId: number,
  mrn: string | null
): Promise<Array<{ sourceId: number; message: unknown }>> {
  const forPatient = eq(parkedSourceVisitTable.patientSourceId, patientSourceId);

  return db
    .select({ sourceId: parkedSourceVisitTable.sourceId, message: parkedSourceVisitTable.message })
    .from(parkedSourceVisitTable)
    .where(
      and(
        eq(parkedSourceVisitTable.tenantId, tenantId),
        mrn
          ? or(forPatient, eq(sql`lower(${parkedSourceVisitTable.mrn})`, mrn.toLowerCase()))
          : forPatient
      )
    )
    .orderBy(asc(parkedSourceVisitTable.id));
}

/**
 * Removes a parked Source Visit once a message at least as new reached the Visit. Parked rows
 * are transient sync state, so this is a hard delete (ADR 0012's named exception).
 */
async function deleteParkedVisit(tenantId: string, stamp: SourceStamp): Promise<void> {
  await db
    .delete(parkedSourceVisitTable)
    .where(
      and(
        eq(parkedSourceVisitTable.tenantId, tenantId),
        eq(parkedSourceVisitTable.sourceId, stamp.sourceId),
        lte(parkedSourceVisitTable.sourceVersion, stamp.sourceVersion)
      )
    );
}

export const visitSyncRepository = {
  parkVisit,
  createSyncedVisit,
  updateSyncedVisit,
  deleteSyncedVisit,
  deleteParkedVisit,
  findPatientIdByMrn,
  findVisitBySourceId,
  findPatientIdBySourceId,
  findVisitTypeByCodeOrName,
  findParkedVisitsForPatient,
  findAdmitSourceIdByCodeOrName,
  findDoctorIdByRegistrationNumber,
};
