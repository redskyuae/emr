import { StatusCodes } from 'http-status-codes';

import { getDatabaseError } from '@/app/api/lib/utils/db-errors';
import type { CommandResult } from '@/app/api/lib/utils/types';
import { sourceSyncRepository } from '../../source-sync/repository/source-sync-repository';
import type { SourceSyncContext } from '../../source-sync/schemas/source-sync-schema';
import { treatmentSyncRepository } from '../repository/treatment-sync-repository';
import type {
  TreatmentSessionSyncOutcome,
  TreatmentSessionSyncPlan,
} from '../schemas/treatment-sync-schema';
import { validateTreatmentSessionSync } from '../validator/treatment-sync-validator';

function planStamp(plan: TreatmentSessionSyncPlan) {
  return plan.action === 'park' ? plan.parked.stamp : plan.stamp;
}

// The row changed between validation and the write: another Source session took it, or it or
// its plan was removed. A second attempt validates against the new state.
class RowTaken extends Error {}

// Another session of the plan already has the Visit, which no retry changes.
class VisitTaken extends Error {}

async function applyPlan(plan: TreatmentSessionSyncPlan): Promise<TreatmentSessionSyncOutcome> {
  switch (plan.action) {
    case 'skip':
      return {
        outcome: 'skipped',
        sourceId: plan.stamp.sourceId,
        sessionId: plan.sessionId ?? null,
      };
    case 'record-removal': {
      const recorded = await sourceSyncRepository.recordRemoval(
        plan.tenantId,
        'treatment-session',
        plan.stamp
      );
      return {
        outcome: recorded ? 'removed' : 'skipped',
        sourceId: plan.stamp.sourceId,
        sessionId: null,
      };
    }
    case 'park':
      await treatmentSyncRepository.parkRecord(plan.tenantId, plan.parked);
      return { outcome: 'parked', sourceId: plan.parked.stamp.sourceId, sessionId: null };
    case 'write': {
      const result = await treatmentSyncRepository.writeSyncedSession(
        plan.tenantId,
        plan.targetId,
        plan.stamp,
        plan.values,
        plan.displaces
      );

      if (result === 'taken') throw new RowTaken();
      if (result === 'visit-taken') throw new VisitTaken();

      return {
        // A row the Source session did not hold before is new to it.
        outcome: result === 'stale' ? 'skipped' : plan.previousId === null ? 'created' : 'updated',
        sourceId: plan.stamp.sourceId,
        sessionId: plan.targetId,
      };
    }
    case 'release': {
      // Frees the row and records the removal together, so older upserts stay out.
      const released = await treatmentSyncRepository.releaseSyncedSession(
        plan.tenantId,
        plan.sessionId,
        plan.stamp
      );

      return {
        outcome: released ? 'removed' : 'skipped',
        sourceId: plan.stamp.sourceId,
        sessionId: plan.sessionId,
      };
    }
  }
}

/**
 * Applies a validated plan, and settles the parked versions of the Source session it makes
 * obsolete. A session parked for a missing treatment is checked once more after parking: a
 * treatment synced meanwhile may have looked for parked sessions before this one was parked.
 */
async function apply(
  plan: TreatmentSessionSyncPlan,
  payload: unknown,
  context: SourceSyncContext
): Promise<TreatmentSessionSyncOutcome> {
  const outcome = await applyPlan(plan);

  if (outcome.outcome === 'parked') {
    const again = await validateTreatmentSessionSync(payload, context);
    return again.success && again.data.action !== 'park'
      ? apply(again.data, payload, context)
      : outcome;
  }

  const settledBy =
    plan.action === 'release' || plan.action === 'record-removal' ? 'removal' : 'upsert';
  await treatmentSyncRepository.deleteParkedRecord(
    context.tenantId,
    'treatment-session',
    planStamp(plan),
    settledBy
  );

  return outcome;
}

// Conflicts that a second attempt can clear: two workers syncing one Source session.
const RETRYABLE_CONFLICTS = ['patient_treatment_plan_session_tenant_source_idx'];

// A Visit delivers at most one Session of each plan, which no retry changes.
const VISIT_CONFLICTS = ['patient_treatment_plan_session_tenant_plan_started_visit_idx'];

/** Applies one Treatment Session Sync message to the session rows of the Tenant's plans. */
export async function applyTreatmentSessionSyncCommand(
  payload: unknown,
  context: SourceSyncContext
): Promise<CommandResult<TreatmentSessionSyncOutcome>> {
  const validation = await validateTreatmentSessionSync(payload, context);

  if (!validation.success) return validation;

  const plan = validation.data;
  const sourceId = planStamp(plan).sourceId;

  try {
    return { success: true, data: await apply(plan, payload, context) };
  } catch (error) {
    const dbError = getDatabaseError(error);
    const constraint = dbError?.code === '23505' ? (dbError.constraint ?? '') : '';

    if (error instanceof RowTaken || RETRYABLE_CONFLICTS.includes(constraint)) {
      return {
        success: false,
        errors: [`Source treatment session ${sourceId} was synced concurrently. Please retry.`],
        status: StatusCodes.CONFLICT,
      };
    }

    if (error instanceof VisitTaken || VISIT_CONFLICTS.includes(constraint)) {
      return {
        success: false,
        errors: [
          `Source treatment session ${sourceId} would give its plan a second session in one Visit.`,
        ],
        status: StatusCodes.UNPROCESSABLE_ENTITY,
      };
    }

    throw error;
  }
}
