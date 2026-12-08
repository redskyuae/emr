import { and, desc, eq, or, sql } from 'drizzle-orm';

import { db } from '@/app/db';
import { admitSource as admitSourceTable } from '@/app/db/schema/admit-source';
import { doctor as doctorTable } from '@/app/db/schema/doctor';
import { patient as patientTable } from '@/app/db/schema/patient';
import { visit as visitTable } from '@/app/db/schema/visit';
import { visitType as visitTypeTable } from '@/app/db/schema/visit-type';
import { patientTreatmentPlanRepository } from '../../patient-treatment-plan/repository/patient-treatment-plan-repository';
import { allocateQueueToken, allocateVisitNumber } from '../../visit/repository/visit-repository';
import type { VisitStatus } from '../../visit/schemas/visit-schema';
import type { SourceStamp, SyncedVisit, SyncedVisitValues } from '../schemas/visit-sync-schema';

// A message only lands when it is newer than what the Visit already holds: a higher
// sourceVersion, or the same version with different content. Checking it in the UPDATE
// itself means two subscribers racing on one Source Visit cannot roll it backwards.
function isNewerThanStored(stamp: SourceStamp) {
  return sql`(
    ${visitTable.sourceVersion} is null
    or ${visitTable.sourceVersion} < ${stamp.sourceVersion}
    or (${visitTable.sourceVersion} = ${stamp.sourceVersion}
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

/** Returns undefined when a newer message already reached the Visit. */
async function updateSyncedVisit(
  tenantId: string,
  visitId: number,
  stamp: SourceStamp,
  values: SyncedVisitValues,
  reallocateQueueToken: boolean
): Promise<number | undefined> {
  return db.transaction(async (tx) => {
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

    return updated?.id;
  });
}

/** Soft-deletes the Visit; returns false when a newer message already reached it. */
async function removeSyncedVisit(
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
    await patientTreatmentPlanRepository.releaseStartedSessionsForVisit(visitId, tenantId, tx);

    return true;
  });
}

export const visitSyncRepository = {
  createSyncedVisit,
  updateSyncedVisit,
  removeSyncedVisit,
  findPatientIdByMrn,
  findVisitBySourceId,
  findVisitTypeByCodeOrName,
  findAdmitSourceIdByCodeOrName,
  findDoctorIdByRegistrationNumber,
};
