import { and, asc, desc, eq, gt, inArray, isNull, lt, lte, ne, or, sql } from 'drizzle-orm';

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
import { appointmentStatusSyncRepository } from '../../appointment/repository/appointment-status-sync-repository';
import { sourceSyncRepository } from '../../source-sync/repository/source-sync-repository';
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
import { sessionProgress } from '../schemas/treatment-sync-schema';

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

/** The live Patient with this MRN, and the Source Patient it was synced from, if any. */
async function findPatientByMrn(
  tenantId: string,
  mrn: string
): Promise<{ id: number; sourceId: number | null } | undefined> {
  const [row] = await db
    .select({ id: patientTable.id, sourceId: patientTable.sourceId })
    .from(patientTable)
    .where(
      and(
        eq(patientTable.tenantId, tenantId),
        eq(sql`lower(${patientTable.mrn})`, mrn.toLowerCase()),
        eq(patientTable.isDeleted, false)
      )
    )
    .limit(1);

  return row;
}

/** The live Visit synced from this Source Visit, and its Patient. */
async function findVisitBySourceId(
  tenantId: string,
  visitSourceId: number
): Promise<{ id: number; patientId: number } | undefined> {
  const [row] = await db
    .select({ id: visitTable.id, patientId: visitTable.patientId })
    .from(visitTable)
    .where(
      and(
        eq(visitTable.tenantId, tenantId),
        eq(visitTable.sourceId, visitSourceId),
        eq(visitTable.isDeleted, false)
      )
    )
    .limit(1);

  return row;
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
    sourceVisitId: values.sourceVisitId,
    assignedVisitId: values.assignedVisitId,
    sessionStructure: values.sessionStructure,
  };
}

// On an update, a Visit linked after the plan was written stays linked while the Source
// treatment names the same Source Visit.
function updatedPlanColumns(values: SyncedPlanValues) {
  return {
    ...planColumns(values),
    assignedVisitId:
      values.assignedVisitId ??
      (values.sourceVisitId === null
        ? null
        : sql<number | null>`case when ${planTable.sourceVisitId} = ${values.sourceVisitId}
            then ${planTable.assignedVisitId} end`),
  };
}

function range(from: number, to: number) {
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, index) => from + index);
}

/**
 * Locks a live plan for a change to it or to its sessions. Every Treatment Sync write to a
 * plan's sessions takes this lock first, so a shrink and a session write never interleave.
 */
async function lockPlan(tx: Transaction, tenantId: string, planId: number) {
  const [plan] = await tx
    .select({
      isDeleted: planTable.isDeleted,
      sourceVersion: planTable.sourceVersion,
      sourceHash: planTable.sourceHash,
    })
    .from(planTable)
    .where(and(eq(planTable.id, planId), eq(planTable.tenantId, tenantId)))
    .for('update');

  return plan;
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

/**
 * Why the live session rows above `total` cannot be dropped, if they cannot: `in-use` when one
 * was started, completed or synced, which no wait changes, or `booked` when the only reason is
 * an Appointment that has reserved one. The rows are locked first, in id order, and their
 * reservations read after: booking locks the session row, so a booking that was writing is
 * committed by the time the reservations are read.
 */
async function lockSessionsAbove(tx: Transaction, tenantId: string, planId: number, total: number) {
  const above = await tx
    .select({
      id: sessionTable.id,
      sourceId: sessionTable.sourceId,
      startedVisitId: sessionTable.startedVisitId,
      completionStatus: sessionTable.completionStatus,
    })
    .from(sessionTable)
    .where(
      and(
        eq(sessionTable.tenantId, tenantId),
        eq(sessionTable.patientTreatmentPlanId, planId),
        eq(sessionTable.isDeleted, false),
        gt(sessionTable.sessionNumber, total)
      )
    )
    .orderBy(asc(sessionTable.id))
    .for('update');

  const inUse = above.some(
    (row) =>
      row.completionStatus !== 'PENDING' || row.startedVisitId !== null || row.sourceId !== null
  );

  if (inUse) return { ids: [], blocked: 'in-use' as const };
  if (above.length === 0) return { ids: [], blocked: null };

  const ids = above.map((row) => row.id);
  const [reserved] = await tx
    .select({ id: reservationTable.id })
    .from(reservationTable)
    .where(
      and(
        eq(reservationTable.tenantId, tenantId),
        inArray(reservationTable.patientTreatmentPlanSessionId, ids),
        eq(reservationTable.isDeleted, false)
      )
    )
    .limit(1);

  return reserved ? { ids: [], blocked: 'booked' as const } : { ids, blocked: null };
}

/**
 * Writes the Source treatment over its plan, bringing a removed plan back, and adds or drops
 * pending session rows so the plan has exactly `totalSessions`. `stale` means a newer message
 * already reached it. Nothing is written when a session it would drop was started, completed or
 * synced (`sessions-in-use`), or is booked for an Appointment (`sessions-booked`).
 */
async function updateSyncedPlan(
  tenantId: string,
  planId: number,
  stamp: SourceStamp,
  values: SyncedPlanValues
): Promise<'updated' | 'stale' | 'sessions-in-use' | 'sessions-booked'> {
  return db.transaction(async (tx) => {
    const current = await lockPlan(tx, tenantId, planId);

    if (!current || !isNewer(current, stamp)) return 'stale';

    const above = await lockSessionsAbove(tx, tenantId, planId, values.totalSessions);

    if (above.blocked === 'in-use') return 'sessions-in-use';
    if (above.blocked === 'booked') return 'sessions-booked';

    const now = new Date();
    await tx
      .update(planTable)
      .set({
        ...updatedPlanColumns(values),
        ...sourceColumns(stamp),
        isDeleted: false,
        deletedOn: null,
        modifiedOn: now,
      })
      .where(and(eq(planTable.id, planId), eq(planTable.tenantId, tenantId)));

    if (above.ids.length > 0) {
      await tx
        .update(sessionTable)
        .set({ isDeleted: true, deletedOn: now, modifiedOn: now })
        .where(and(eq(sessionTable.tenantId, tenantId), inArray(sessionTable.id, above.ids)));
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
async function deleteSyncedPlan(
  tenantId: string,
  planId: number,
  stamp: SourceStamp
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const current = await lockPlan(tx, tenantId, planId);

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
      completionStatus: sessionTable.completionStatus,
      startedVisitId: sessionTable.startedVisitId,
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
    ? {
        id: row.id,
        sourceId: row.sourceId,
        isReserved: row.reservationId !== null,
        completionStatus: row.completionStatus,
        startedVisitId: row.startedVisitId,
      }
    : undefined;
}

// A session row back to pending, holding no Source session: what a removal leaves.
const pendingColumns = {
  sourceId: null,
  sourceVersion: null,
  sourceHash: null,
  sourceVisitId: null,
  startedAt: null,
  startedVisitId: null,
  completedAt: null,
  completedVisitId: null,
  completionSource: null,
  completionStatus: 'PENDING' as const,
};

/** Whether another live session of the plan was started or completed in this Visit. */
async function isVisitTaken(
  tx: Transaction,
  tenantId: string,
  planId: number,
  sessionId: number,
  visitId: number
) {
  const [other] = await tx
    .select({ id: sessionTable.id })
    .from(sessionTable)
    .where(
      and(
        eq(sessionTable.tenantId, tenantId),
        eq(sessionTable.patientTreatmentPlanId, planId),
        eq(sessionTable.isDeleted, false),
        ne(sessionTable.id, sessionId),
        or(eq(sessionTable.startedVisitId, visitId), eq(sessionTable.completedVisitId, visitId))
      )
    )
    .limit(1);

  return other !== undefined;
}

type LockedVisit = { status: string; completedAt: Date | null } | undefined;

/**
 * Locks the Visit a session write names. A local start, a Visit's completion and every
 * Treatment Sync write take this lock before any session row, so a session given a Visit here
 * and one started in it locally cannot both pass their checks.
 */
async function lockVisit(tx: Transaction, tenantId: string, visitId: number): Promise<LockedVisit> {
  const [visit] = await tx
    .select({ status: visitTable.status, completedAt: visitTable.completedAt })
    .from(visitTable)
    .where(
      and(
        eq(visitTable.id, visitId),
        eq(visitTable.tenantId, tenantId),
        eq(visitTable.isDeleted, false)
      )
    )
    .for('update');

  return visit;
}

/**
 * A session the Source System has in progress starts in its Visit only while that Visit is
 * open, as a local start does. A Visit completed meanwhile completes it, as completing the
 * Visit would have; a cancelled or deleted one leaves it pending.
 */
function startInOpenVisit(values: SyncedSessionValues, visit: LockedVisit): SyncedSessionValues {
  if (values.startedVisitId === null) return values;

  if (visit && (visit.status === 'CHECKED_IN' || visit.status === 'IN_CONSULTATION')) {
    return values;
  }

  const notStarted = { ...values, startedVisitId: null, startedAt: null };

  if (visit?.status === 'COMPLETED' && visit.completedAt) {
    return {
      ...notStarted,
      completionStatus: 'COMPLETED',
      completionSource: 'VISIT',
      completedVisitId: values.startedVisitId,
      completedAt: visit.completedAt,
    };
  }

  return notStarted;
}

type SessionWrite = 'updated' | 'stale' | 'taken' | 'visit-taken';

/**
 * Writes a Source treatment session onto its plan session row, under its plan's lock. The row
 * that holds the Source session now (when its number or treatment changed) is locked and
 * checked too, and returns to pending once the session moves off it. Returns `stale` when a
 * newer message already reached the Source session, `taken` when the row changed since it was
 * validated (another Source session holds it, or it or its plan was removed), and
 * `visit-taken` when another session of the plan already has the Visit.
 */
async function writeSyncedSession(
  tenantId: string,
  targetId: number,
  stamp: SourceStamp,
  values: SyncedSessionValues,
  // The other Source session validated as holding the row, which this one replaces.
  displaces: number | null = null
): Promise<SessionWrite> {
  return db.transaction(async (tx): Promise<SessionWrite> => {
    const namedVisitId = values.completedVisitId ?? values.startedVisitId;
    const visit = namedVisitId === null ? undefined : await lockVisit(tx, tenantId, namedVisitId);
    // The row the Source session moves off returns to pending, so its Appointments change too.
    const [previous] = await tx
      .select({ id: sessionTable.id })
      .from(sessionTable)
      .where(and(eq(sessionTable.tenantId, tenantId), eq(sessionTable.sourceId, stamp.sourceId)));
    await appointmentStatusSyncRepository.lockAppointmentsForSessions(tx, tenantId, {
      sessionIds: previous ? [targetId, previous.id] : [targetId],
    });
    const [located] = await tx
      .select({ planId: sessionTable.patientTreatmentPlanId })
      .from(sessionTable)
      .where(and(eq(sessionTable.id, targetId), eq(sessionTable.tenantId, tenantId)));

    if (!located) return 'taken';

    const plan = await lockPlan(tx, tenantId, located.planId);
    const [target] = await tx
      .select({
        sourceId: sessionTable.sourceId,
        isDeleted: sessionTable.isDeleted,
        completionStatus: sessionTable.completionStatus,
        startedVisitId: sessionTable.startedVisitId,
      })
      .from(sessionTable)
      .where(and(eq(sessionTable.id, targetId), eq(sessionTable.tenantId, tenantId)))
      .for('update');

    if (!plan || plan.isDeleted || !target || target.isDeleted) return 'taken';

    // Another Source session holds the row: only the one validated as further along replaces it.
    if (
      target.sourceId !== null &&
      target.sourceId !== stamp.sourceId &&
      (target.sourceId !== displaces || sessionProgress(values) <= sessionProgress(target))
    ) {
      return 'taken';
    }

    const [holder] = await tx
      .select({
        id: sessionTable.id,
        isDeleted: sessionTable.isDeleted,
        sourceVersion: sessionTable.sourceVersion,
        sourceHash: sessionTable.sourceHash,
      })
      .from(sessionTable)
      .where(and(eq(sessionTable.tenantId, tenantId), eq(sessionTable.sourceId, stamp.sourceId)))
      .for('update');

    if (holder && !isNewer({ ...holder, isDeleted: false }, stamp)) return 'stale';

    const written = startInOpenVisit(values, visit);
    const visitId = written.completedVisitId ?? written.startedVisitId;

    if (visitId !== null && (await isVisitTaken(tx, tenantId, located.planId, targetId, visitId))) {
      return 'visit-taken';
    }

    const now = new Date();

    if (holder && holder.id !== targetId) {
      await tx
        .update(sessionTable)
        .set({ ...pendingColumns, modifiedOn: now })
        .where(and(eq(sessionTable.id, holder.id), eq(sessionTable.tenantId, tenantId)));
    }

    const { durationMinutes, ...state } = written;
    await tx
      .update(sessionTable)
      .set({
        ...state,
        ...sourceColumns(stamp),
        ...(durationMinutes === null ? {} : { durationMinutes }),
        modifiedOn: now,
      })
      .where(and(eq(sessionTable.id, targetId), eq(sessionTable.tenantId, tenantId)));

    // The Procedure Appointments that booked a Session follow it, as they do for one started or
    // completed here. A Session that was and stays pending has nothing to pass on.
    const changed = sessionProgress(target) > 0 || sessionProgress(written) > 0 ? [targetId] : [];
    await appointmentStatusSyncRepository.syncAppointmentsForSessions(
      holder && holder.id !== targetId ? [...changed, holder.id] : changed,
      tenantId,
      tx
    );

    return 'updated';
  });
}

/**
 * Returns the session row a removed Source session was synced to to pending, frees it of the
 * Source session and records the removal, all at once: older upserts delivered after it are
 * skipped. Returns false, writing nothing, when a newer message already reached the row.
 */
async function releaseSyncedSession(
  tenantId: string,
  sessionId: number,
  stamp: SourceStamp
): Promise<boolean> {
  return db.transaction(async (tx) => {
    await appointmentStatusSyncRepository.lockAppointmentsForSessions(tx, tenantId, {
      sessionIds: [sessionId],
    });
    const [released] = await tx
      .update(sessionTable)
      .set({ ...pendingColumns, modifiedOn: new Date() })
      .where(
        and(
          eq(sessionTable.id, sessionId),
          eq(sessionTable.tenantId, tenantId),
          eq(sessionTable.sourceId, stamp.sourceId),
          or(
            isNull(sessionTable.sourceVersion),
            lt(sessionTable.sourceVersion, stamp.sourceVersion),
            and(
              eq(sessionTable.sourceVersion, stamp.sourceVersion),
              sql`${sessionTable.sourceHash} is distinct from ${stamp.sourceHash}`
            )
          )
        )
      )
      .returning({ id: sessionTable.id });

    if (!released) return false;

    await appointmentStatusSyncRepository.syncAppointmentsForSessions([released.id], tenantId, tx);
    await sourceSyncRepository.recordRemoval(tenantId, 'treatment-session', stamp, tx);
    return true;
  });
}

/**
 * Links the Source-completed sessions that name a Source Visit to that Visit once it is in the
 * EMR, when it is their plan's Patient's and no other session of the plan has it. Returns the
 * Source ids of the sessions it linked.
 */
async function linkSourceVisitSessions(
  tenantId: string,
  visitSourceId: number,
  visit: { id: number; patientId: number }
): Promise<number[]> {
  const candidates = await db
    .select({ id: sessionTable.id, planId: sessionTable.patientTreatmentPlanId })
    .from(sessionTable)
    .innerJoin(
      planTable,
      and(
        eq(planTable.id, sessionTable.patientTreatmentPlanId),
        eq(planTable.tenantId, tenantId),
        eq(planTable.patientId, visit.patientId),
        eq(planTable.isDeleted, false)
      )
    )
    .where(
      and(
        eq(sessionTable.tenantId, tenantId),
        eq(sessionTable.sourceVisitId, visitSourceId),
        eq(sessionTable.completionSource, 'SOURCE_SYNC'),
        isNull(sessionTable.completedVisitId),
        eq(sessionTable.isDeleted, false)
      )
    )
    .orderBy(asc(sessionTable.id));

  const linked: number[] = [];

  for (const candidate of candidates) {
    const sourceId = await db.transaction(async (tx) => {
      if (!(await lockVisit(tx, tenantId, visit.id))) return null;

      await appointmentStatusSyncRepository.lockAppointmentsForSessions(tx, tenantId, {
        sessionIds: [candidate.id],
      });
      await lockPlan(tx, tenantId, candidate.planId);

      if (await isVisitTaken(tx, tenantId, candidate.planId, candidate.id, visit.id)) {
        return null;
      }

      const [row] = await tx
        .update(sessionTable)
        .set({ completedVisitId: visit.id, modifiedOn: new Date() })
        .where(
          and(
            eq(sessionTable.id, candidate.id),
            eq(sessionTable.tenantId, tenantId),
            eq(sessionTable.sourceVisitId, visitSourceId),
            eq(sessionTable.completionSource, 'SOURCE_SYNC'),
            isNull(sessionTable.completedVisitId),
            eq(sessionTable.isDeleted, false)
          )
        )
        .returning({ sourceId: sessionTable.sourceId });

      // Knowing the Visit's day can show that a No Show Appointment was attended after all.
      if (row) {
        await appointmentStatusSyncRepository.syncAppointmentsForSessions(
          [candidate.id],
          tenantId,
          tx
        );
      }

      return row?.sourceId ?? null;
    });

    if (sourceId !== null) linked.push(sourceId);
  }

  return linked;
}

/**
 * The Source Visits this Patient's Source-completed sessions name that the EMR now has but the
 * sessions are not linked to yet: what is left when a link failed after its Visit arrived.
 */
async function findUnlinkedSourceVisitIds(tenantId: string, patientId: number): Promise<number[]> {
  const planRows = await db
    .selectDistinct({ visitSourceId: visitTable.sourceId })
    .from(planTable)
    .innerJoin(
      visitTable,
      and(
        eq(visitTable.sourceId, planTable.sourceVisitId),
        eq(visitTable.tenantId, tenantId),
        eq(visitTable.patientId, patientId),
        eq(visitTable.isDeleted, false)
      )
    )
    .where(
      and(
        eq(planTable.tenantId, tenantId),
        eq(planTable.patientId, patientId),
        isNull(planTable.assignedVisitId),
        eq(planTable.isDeleted, false)
      )
    );
  const rows = await db
    .selectDistinct({ visitSourceId: visitTable.sourceId })
    .from(sessionTable)
    .innerJoin(
      planTable,
      and(
        eq(planTable.id, sessionTable.patientTreatmentPlanId),
        eq(planTable.tenantId, tenantId),
        eq(planTable.patientId, patientId),
        eq(planTable.isDeleted, false)
      )
    )
    .innerJoin(
      visitTable,
      and(
        eq(visitTable.sourceId, sessionTable.sourceVisitId),
        eq(visitTable.tenantId, tenantId),
        eq(visitTable.patientId, patientId),
        eq(visitTable.isDeleted, false)
      )
    )
    .where(
      and(
        eq(sessionTable.tenantId, tenantId),
        eq(sessionTable.completionSource, 'SOURCE_SYNC'),
        isNull(sessionTable.completedVisitId),
        eq(sessionTable.isDeleted, false)
      )
    )
    .orderBy(asc(visitTable.sourceId));
  const ids = new Set(
    [...rows, ...planRows].flatMap((row) => (row.visitSourceId === null ? [] : [row.visitSourceId]))
  );

  return [...ids].sort((a, b) => a - b);
}

/**
 * Links the synced plans assigned in a Source Visit to that Visit once the EMR has it, when it
 * is their Patient's. Returns the Source ids of the plans it linked.
 */
async function linkSourceVisitPlans(
  tenantId: string,
  visitSourceId: number,
  visit: { id: number; patientId: number }
): Promise<number[]> {
  const linked = await db
    .update(planTable)
    .set({ assignedVisitId: visit.id, modifiedOn: new Date() })
    .where(
      and(
        eq(planTable.tenantId, tenantId),
        eq(planTable.sourceVisitId, visitSourceId),
        eq(planTable.patientId, visit.patientId),
        isNull(planTable.assignedVisitId),
        eq(planTable.isDeleted, false)
      )
    )
    .returning({ sourceId: planTable.sourceId });

  return linked.flatMap((row) => (row.sourceId === null ? [] : [row.sourceId]));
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
 * The Source treatments of a Patient's synced plans that have sessions parked for them. A
 * Patient's sync releases those sessions too, so a release that failed part-way resumes when
 * the Patient is redelivered, whether or not its treatment was still parked.
 */
async function findTreatmentsWithParkedSessions(
  tenantId: string,
  patientId: number
): Promise<number[]> {
  const rows = await db
    .selectDistinct({ sourceId: planTable.sourceId })
    .from(parkedTable)
    .innerJoin(
      planTable,
      and(
        eq(planTable.tenantId, tenantId),
        eq(planTable.sourceId, parkedTable.waitsForSourceId),
        eq(planTable.patientId, patientId),
        eq(planTable.isDeleted, false)
      )
    )
    .where(and(eq(parkedTable.tenantId, tenantId), eq(parkedTable.waitsFor, 'treatment')));

  return rows.flatMap((row) => (row.sourceId === null ? [] : [row.sourceId]));
}

/**
 * Removes a parked record that an applied message settles. Parked rows are transient sync
 * state, so this is a hard delete (ADR 0012's named exception). An upsert settles older
 * versions and the same version with the same content; a same-version correction parked
 * meanwhile stays. A removal settles every version up to its own.
 */
async function deleteParkedRecord(
  tenantId: string,
  recordType: ParkedTreatmentRecord['recordType'],
  stamp: SourceStamp,
  settledBy: 'upsert' | 'removal'
): Promise<void> {
  await db
    .delete(parkedTable)
    .where(
      and(
        eq(parkedTable.tenantId, tenantId),
        eq(parkedTable.recordType, recordType),
        eq(parkedTable.sourceId, stamp.sourceId),
        settledBy === 'removal'
          ? lte(parkedTable.sourceVersion, stamp.sourceVersion)
          : or(
              lt(parkedTable.sourceVersion, stamp.sourceVersion),
              and(
                eq(parkedTable.sourceVersion, stamp.sourceVersion),
                eq(parkedTable.sourceHash, stamp.sourceHash)
              )
            )
      )
    );
}

export const treatmentSyncRepository = {
  parkRecord,
  findTreatment,
  findPatientByMrn,
  createSyncedPlan,
  updateSyncedPlan,
  deleteSyncedPlan,
  findPlanBySourceId,
  findTargetSession,
  writeSyncedSession,
  deleteParkedRecord,
  findVisitBySourceId,
  releaseSyncedSession,
  findParkedWaitingFor,
  findSessionBySourceId,
  findPatientIdBySourceId,
  linkSourceVisitPlans,
  linkSourceVisitSessions,
  findUnlinkedSourceVisitIds,
  findTreatmentsWithParkedSessions,
};
