import { and, asc, desc, eq, gt, inArray, isNull, lte, or, sql } from 'drizzle-orm';

import { db } from '@/app/db';
import { parkedSourceTreatmentRecord as parkedTable } from '@/app/db/schema/parked-source-treatment-record';
import { patient as patientTable } from '@/app/db/schema/patient';
import {
  patientTreatmentPlan as planTable,
  patientTreatmentPlanSession as sessionTable,
  patientTreatmentPlanSessionReservation as reservationTable,
} from '@/app/db/schema/patient-treatment-plan';
import {
  treatment as treatmentTable,
  treatmentSession as templateTable,
} from '@/app/db/schema/treatment';
import { visit as visitTable } from '@/app/db/schema/visit';
import type { SourceStamp } from '../../source-sync/schemas/source-sync-schema';
import type {
  MatchedTreatment,
  ParkedTreatmentRecord,
  SessionTemplate,
  SyncedPlan,
  SyncedPlanValues,
  SyncedSession,
  SyncedSessionValues,
  TargetSession,
} from '../schemas/treatment-sync-schema';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Whether a change is newer than what a row holds: a higher sourceVersion, or the same version
 * with different content on a live row. The same rule as isStaleChange, read under a row lock.
 */
function isNewer(
  stored: { sourceVersion: number | null; sourceHash: string | null; isDeleted: boolean },
  stamp: SourceStamp
) {
  if (stored.sourceVersion === null || stored.sourceVersion < stamp.sourceVersion) return true;
  return (
    stored.sourceVersion === stamp.sourceVersion &&
    !stored.isDeleted &&
    stored.sourceHash !== stamp.sourceHash
  );
}

function sourceColumns(stamp: SourceStamp) {
  return {
    sourceId: stamp.sourceId,
    sourceVersion: stamp.sourceVersion,
    sourceHash: stamp.sourceHash,
  };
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

async function findVisitIdBySourceId(
  tenantId: string,
  visitSourceId: number
): Promise<number | undefined> {
  const [row] = await db
    .select({ id: visitTable.id })
    .from(visitTable)
    .where(
      and(
        eq(visitTable.tenantId, tenantId),
        eq(visitTable.sourceId, visitSourceId),
        eq(visitTable.isDeleted, false)
      )
    )
    .limit(1);

  return row?.id;
}

/**
 * The Treatment master a Source treatment names: one whose code matches its code, or else one
 * whose name matches its name (or its code). A code match wins, as Tenants treat it as the key.
 */
async function findTreatment(
  tenantId: string,
  code: string | null,
  name: string | null
): Promise<MatchedTreatment | undefined> {
  const values = [code, name].filter((value): value is string => value !== null);
  const codeKey = (code ?? name ?? '').toLowerCase();
  const codeMatches = sql`lower(${treatmentTable.code}) = ${codeKey}`;
  const nameMatches = or(
    ...values.map((value) => eq(sql`lower(${treatmentTable.name})`, value.toLowerCase()))
  );

  const [treatment] = await db
    .select({
      id: treatmentTable.id,
      code: treatmentTable.code,
      name: treatmentTable.name,
      sessionStructure: treatmentTable.sessionStructure,
    })
    .from(treatmentTable)
    .where(
      and(
        eq(treatmentTable.tenantId, tenantId),
        eq(treatmentTable.isDeleted, false),
        or(codeMatches, nameMatches)
      )
    )
    .orderBy(desc(codeMatches), asc(treatmentTable.id))
    .limit(1);

  if (!treatment) return undefined;

  const templates: SessionTemplate[] = await db
    .select({
      id: templateTable.id,
      sessionNumber: templateTable.sessionNumber,
      label: templateTable.label,
      procedure: templateTable.procedure,
      durationMinutes: templateTable.durationMinutes,
      setupMinutes: templateTable.setupMinutes,
      cleaningMinutes: templateTable.cleaningMinutes,
      preparation: templateTable.preparation,
      warning: templateTable.warning,
      equipment: templateTable.equipment,
      roomType: templateTable.roomType,
      therapistSkill: templateTable.therapistSkill,
    })
    .from(templateTable)
    .where(
      and(
        eq(templateTable.tenantId, tenantId),
        eq(templateTable.treatmentId, treatment.id),
        eq(templateTable.isDeleted, false)
      )
    )
    .orderBy(asc(templateTable.sessionNumber));

  return {
    ...treatment,
    sessionStructure: treatment.sessionStructure as MatchedTreatment['sessionStructure'],
    templates,
  };
}

async function findPlanBySourceId(
  tenantId: string,
  sourceId: number
): Promise<SyncedPlan | undefined> {
  const [row] = await db
    .select({
      id: planTable.id,
      patientId: planTable.patientId,
      isDeleted: planTable.isDeleted,
      sourceVersion: planTable.sourceVersion,
      sourceHash: planTable.sourceHash,
    })
    .from(planTable)
    .where(and(eq(planTable.tenantId, tenantId), eq(planTable.sourceId, sourceId)))
    .limit(1);

  return row;
}

/**
 * The session row values for session `sessionNumber` of a plan: copied from the Treatment's
 * template as assignment does (a Repeatable Treatment's one template, or a Sequenced
 * Treatment's template of that number, or its last), or named after the treatment when no
 * Treatment master matched.
 */
function sessionRow(
  tenantId: string,
  planId: number,
  sessionNumber: number,
  values: SyncedPlanValues
) {
  const { templates } = values;
  const template =
    values.sessionStructure === 'SEQUENCED'
      ? (templates.find((t) => t.sessionNumber === sessionNumber) ?? templates.at(-1))
      : templates[0];

  return {
    tenantId,
    sessionNumber,
    patientTreatmentPlanId: planId,
    treatmentSessionId: template?.id ?? null,
    label: template?.label ?? values.treatmentName,
    procedure: template?.procedure ?? values.treatmentName,
    durationMinutes: template?.durationMinutes ?? null,
    setupMinutes: template?.setupMinutes ?? null,
    cleaningMinutes: template?.cleaningMinutes ?? null,
    preparation: template?.preparation ?? null,
    warning: template?.warning ?? null,
    equipment: template?.equipment ?? null,
    roomType: template?.roomType ?? null,
    therapistSkill: template?.therapistSkill ?? null,
  };
}

function planColumns(values: SyncedPlanValues) {
  return {
    patientId: values.patientId,
    treatmentId: values.treatmentId,
    treatmentName: values.treatmentName,
    treatmentCode: values.treatmentCode,
    totalSessions: values.totalSessions,
    statusOverride: values.statusOverride,
    sessionStructure: values.sessionStructure,
  };
}

function range(from: number, to: number) {
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, index) => from + index);
}

/** Creates the plan and one pending session row per planned session, as assignment does. */
async function createSyncedPlan(
  tenantId: string,
  stamp: SourceStamp,
  values: SyncedPlanValues
): Promise<number> {
  return db.transaction(async (tx) => {
    const [plan] = await tx
      .insert(planTable)
      .values({
        ...planColumns(values),
        ...sourceColumns(stamp),
        tenantId,
        ...(values.assignedAt ? { createdOn: values.assignedAt } : {}),
      })
      .returning({ id: planTable.id });

    await tx
      .insert(sessionTable)
      .values(range(1, values.totalSessions).map((n) => sessionRow(tenantId, plan.id, n, values)));

    return plan.id;
  });
}

/** The live session rows above `totalSessions` that a smaller plan would have to drop. */
async function findSessionsAbove(tx: Transaction, tenantId: string, planId: number, total: number) {
  return tx
    .select({
      id: sessionTable.id,
      sourceId: sessionTable.sourceId,
      startedVisitId: sessionTable.startedVisitId,
      completionStatus: sessionTable.completionStatus,
      reservationId: reservationTable.id,
    })
    .from(sessionTable)
    .leftJoin(
      reservationTable,
      and(
        eq(reservationTable.patientTreatmentPlanSessionId, sessionTable.id),
        eq(reservationTable.tenantId, tenantId),
        eq(reservationTable.isDeleted, false)
      )
    )
    .where(
      and(
        eq(sessionTable.tenantId, tenantId),
        eq(sessionTable.patientTreatmentPlanId, planId),
        eq(sessionTable.isDeleted, false),
        gt(sessionTable.sessionNumber, total)
      )
    );
}

/**
 * Writes the Source treatment over its plan, bringing a removed plan back, and adds or drops
 * pending session rows so the plan has exactly `totalSessions`. `stale` means a newer message
 * already reached it; `sessions-in-use` means a session it would drop was started, completed,
 * synced or booked, so nothing is written.
 */
async function updateSyncedPlan(
  tenantId: string,
  planId: number,
  stamp: SourceStamp,
  values: SyncedPlanValues
): Promise<'updated' | 'stale' | 'sessions-in-use'> {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select({
        isDeleted: planTable.isDeleted,
        sourceVersion: planTable.sourceVersion,
        sourceHash: planTable.sourceHash,
      })
      .from(planTable)
      .where(and(eq(planTable.id, planId), eq(planTable.tenantId, tenantId)))
      .for('update');

    if (!current || !isNewer(current, stamp)) return 'stale';

    const above = await findSessionsAbove(tx, tenantId, planId, values.totalSessions);

    if (
      above.some(
        (row) =>
          row.completionStatus !== 'PENDING' ||
          row.startedVisitId !== null ||
          row.sourceId !== null ||
          row.reservationId !== null
      )
    ) {
      return 'sessions-in-use';
    }

    const now = new Date();
    await tx
      .update(planTable)
      .set({
        ...planColumns(values),
        ...sourceColumns(stamp),
        isDeleted: false,
        deletedOn: null,
        modifiedOn: now,
      })
      .where(and(eq(planTable.id, planId), eq(planTable.tenantId, tenantId)));

    if (above.length > 0) {
      await tx
        .update(sessionTable)
        .set({ isDeleted: true, deletedOn: now, modifiedOn: now })
        .where(
          and(
            eq(sessionTable.tenantId, tenantId),
            inArray(
              sessionTable.id,
              above.map((row) => row.id)
            )
          )
        );
    }

    const [{ highest }] = await tx
      .select({ highest: sql<number>`coalesce(max(${sessionTable.sessionNumber}), 0)::int` })
      .from(sessionTable)
      .where(
        and(
          eq(sessionTable.tenantId, tenantId),
          eq(sessionTable.patientTreatmentPlanId, planId),
          eq(sessionTable.isDeleted, false)
        )
      );

    const missing = range(highest + 1, values.totalSessions);

    if (missing.length > 0) {
      await tx
        .insert(sessionTable)
        .values(missing.map((n) => sessionRow(tenantId, planId, n, values)));
    }

    return 'updated';
  });
}

/**
 * Soft-deletes the plan; its sessions stay with it, hidden as it is, so a newer upsert brings
 * the plan back whole. Returns false when a newer message already reached it.
 */
async function removeSyncedPlan(
  tenantId: string,
  planId: number,
  stamp: SourceStamp
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select({
        isDeleted: planTable.isDeleted,
        sourceVersion: planTable.sourceVersion,
        sourceHash: planTable.sourceHash,
      })
      .from(planTable)
      .where(and(eq(planTable.id, planId), eq(planTable.tenantId, tenantId)))
      .for('update');

    if (!current || !isNewer(current, stamp)) return false;

    const now = new Date();
    await tx
      .update(planTable)
      .set({
        sourceVersion: stamp.sourceVersion,
        sourceHash: stamp.sourceHash,
        isDeleted: true,
        modifiedOn: now,
        deletedOn: sql`coalesce(${planTable.deletedOn}, ${now})`,
      })
      .where(and(eq(planTable.id, planId), eq(planTable.tenantId, tenantId)));

    return true;
  });
}

async function findSessionBySourceId(
  tenantId: string,
  sourceId: number
): Promise<SyncedSession | undefined> {
  const [row] = await db
    .select({
      id: sessionTable.id,
      sessionNumber: sessionTable.sessionNumber,
      sourceHash: sessionTable.sourceHash,
      sourceVersion: sessionTable.sourceVersion,
      patientTreatmentPlanId: sessionTable.patientTreatmentPlanId,
    })
    .from(sessionTable)
    .where(
      and(
        eq(sessionTable.tenantId, tenantId),
        eq(sessionTable.sourceId, sourceId),
        eq(sessionTable.isDeleted, false)
      )
    )
    .limit(1);

  return row;
}

/** The live session row with this number in a live plan. */
async function findTargetSession(
  tenantId: string,
  planId: number,
  sessionNumber: number
): Promise<TargetSession | undefined> {
  const [row] = await db
    .select({
      id: sessionTable.id,
      sourceId: sessionTable.sourceId,
      reservationId: reservationTable.id,
    })
    .from(sessionTable)
    .innerJoin(
      planTable,
      and(
        eq(planTable.id, sessionTable.patientTreatmentPlanId),
        eq(planTable.tenantId, tenantId),
        eq(planTable.isDeleted, false)
      )
    )
    .leftJoin(
      reservationTable,
      and(
        eq(reservationTable.patientTreatmentPlanSessionId, sessionTable.id),
        eq(reservationTable.tenantId, tenantId),
        eq(reservationTable.isDeleted, false)
      )
    )
    .where(
      and(
        eq(sessionTable.tenantId, tenantId),
        eq(sessionTable.patientTreatmentPlanId, planId),
        eq(sessionTable.sessionNumber, sessionNumber),
        eq(sessionTable.isDeleted, false)
      )
    )
    .limit(1);

  return row
    ? { id: row.id, sourceId: row.sourceId, isReserved: row.reservationId !== null }
    : undefined;
}

// A session row back to pending, holding no Source session: what a removal leaves.
const pendingColumns = {
  sourceId: null,
  sourceVersion: null,
  sourceHash: null,
  startedAt: null,
  startedVisitId: null,
  completedAt: null,
  completedVisitId: null,
  completionSource: null,
  completionStatus: 'PENDING' as const,
};

/**
 * Writes a Source treatment session onto its plan session row. When the Source session was
 * synced to another row before (its number or treatment changed), that row goes back to
 * pending first. Returns `stale` when a newer message already reached the row, and `taken`
 * when another Source session reached it first.
 */
async function writeSyncedSession(
  tenantId: string,
  targetId: number,
  previousId: number | null,
  stamp: SourceStamp,
  values: SyncedSessionValues
): Promise<'updated' | 'stale' | 'taken'> {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select({
        sourceId: sessionTable.sourceId,
        sourceVersion: sessionTable.sourceVersion,
        sourceHash: sessionTable.sourceHash,
      })
      .from(sessionTable)
      .where(and(eq(sessionTable.id, targetId), eq(sessionTable.tenantId, tenantId)))
      .for('update');

    // Another Source session reached the row since it was validated.
    if (current && current.sourceId !== null && current.sourceId !== stamp.sourceId) {
      return 'taken';
    }

    const stored =
      current?.sourceId === stamp.sourceId
        ? { ...current, isDeleted: false }
        : { sourceVersion: null, sourceHash: null, isDeleted: false };

    if (!current || !isNewer(stored, stamp)) return 'stale';

    const now = new Date();

    if (previousId !== null && previousId !== targetId) {
      await tx
        .update(sessionTable)
        .set({ ...pendingColumns, modifiedOn: now })
        .where(and(eq(sessionTable.id, previousId), eq(sessionTable.tenantId, tenantId)));
    }

    const { durationMinutes, ...state } = values;
    await tx
      .update(sessionTable)
      .set({
        ...state,
        ...sourceColumns(stamp),
        ...(durationMinutes === null ? {} : { durationMinutes }),
        modifiedOn: now,
      })
      .where(and(eq(sessionTable.id, targetId), eq(sessionTable.tenantId, tenantId)));

    return 'updated';
  });
}

/**
 * Returns the session row a removed Source session was synced to to pending and frees it of
 * the Source session. Returns false when a newer message already reached it.
 */
async function releaseSyncedSession(
  tenantId: string,
  sessionId: number,
  stamp: SourceStamp
): Promise<boolean> {
  const [released] = await db
    .update(sessionTable)
    .set({ ...pendingColumns, modifiedOn: new Date() })
    .where(
      and(
        eq(sessionTable.id, sessionId),
        eq(sessionTable.tenantId, tenantId),
        eq(sessionTable.sourceId, stamp.sourceId),
        or(
          isNull(sessionTable.sourceVersion),
          sql`${sessionTable.sourceVersion} < ${stamp.sourceVersion}`,
          and(
            eq(sessionTable.sourceVersion, stamp.sourceVersion),
            sql`${sessionTable.sourceHash} is distinct from ${stamp.sourceHash}`
          )
        )
      )
    )
    .returning({ id: sessionTable.id });

  return released !== undefined;
}

/**
 * Holds a Source record until what it belongs to arrives. A newer message for the same record
 * replaces the parked one; an older or repeated one leaves it as it is.
 */
async function parkRecord(tenantId: string, parked: ParkedTreatmentRecord): Promise<void> {
  const { stamp } = parked;
  const values = {
    mrn: parked.mrn,
    message: parked.message,
    waitsFor: parked.waitsFor,
    sourceHash: stamp.sourceHash,
    sourceVersion: stamp.sourceVersion,
    waitsForSourceId: parked.waitsForSourceId,
  };

  await db
    .insert(parkedTable)
    .values({ ...values, tenantId, recordType: parked.recordType, sourceId: stamp.sourceId })
    .onConflictDoUpdate({
      target: [parkedTable.tenantId, parkedTable.recordType, parkedTable.sourceId],
      set: { ...values, parkedOn: new Date() },
      setWhere: sql`${parkedTable.sourceVersion} < ${stamp.sourceVersion}
        or (${parkedTable.sourceVersion} = ${stamp.sourceVersion}
          and ${parkedTable.sourceHash} <> ${stamp.sourceHash})`,
    });
}

/**
 * The parked records waiting for a record that has just synced: treatments waiting for a
 * Patient (by its source id or its MRN), or sessions waiting for a treatment.
 */
async function findParkedWaitingFor(
  tenantId: string,
  waitsFor: ParkedTreatmentRecord['waitsFor'],
  sourceId: number,
  mrn: string | null
): Promise<Array<{ sourceId: number; message: unknown }>> {
  const bySourceId = eq(parkedTable.waitsForSourceId, sourceId);

  return db
    .select({ sourceId: parkedTable.sourceId, message: parkedTable.message })
    .from(parkedTable)
    .where(
      and(
        eq(parkedTable.tenantId, tenantId),
        eq(parkedTable.waitsFor, waitsFor),
        mrn ? or(bySourceId, eq(sql`lower(${parkedTable.mrn})`, mrn.toLowerCase())) : bySourceId
      )
    )
    .orderBy(asc(parkedTable.id));
}

/**
 * Removes a parked record once a message at least as new was applied. Parked rows are
 * transient sync state, so this is a hard delete (ADR 0012's named exception).
 */
async function deleteParkedRecord(
  tenantId: string,
  recordType: ParkedTreatmentRecord['recordType'],
  stamp: SourceStamp
): Promise<void> {
  await db
    .delete(parkedTable)
    .where(
      and(
        eq(parkedTable.tenantId, tenantId),
        eq(parkedTable.recordType, recordType),
        eq(parkedTable.sourceId, stamp.sourceId),
        lte(parkedTable.sourceVersion, stamp.sourceVersion)
      )
    );
}

export const treatmentSyncRepository = {
  parkRecord,
  findTreatment,
  createSyncedPlan,
  updateSyncedPlan,
  removeSyncedPlan,
  findPatientIdByMrn,
  findPlanBySourceId,
  findTargetSession,
  writeSyncedSession,
  deleteParkedRecord,
  releaseSyncedSession,
  findParkedWaitingFor,
  findVisitIdBySourceId,
  findSessionBySourceId,
  findPatientIdBySourceId,
};
