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

// Another Source session reached the row between validation and the write.
class RowTaken extends Error {}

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
        plan.previousId,
        plan.stamp,
        plan.values
      );

      if (result === 'taken') throw new RowTaken();

      return {
        // A row the Source session did not hold before is new to it.
        outcome: result === 'stale' ? 'skipped' : plan.previousId === null ? 'created' : 'updated',
        sourceId: plan.stamp.sourceId,
        sessionId: plan.targetId,
      };
    }
    case 'release': {
      const released = await treatmentSyncRepository.releaseSyncedSession(
        plan.tenantId,
        plan.sessionId,
        plan.stamp
      );

      // The row no longer holds the Source session, so the removal keeps older upserts out.
      if (released) {
        await sourceSyncRepository.recordRemoval(plan.tenantId, 'treatment-session', plan.stamp);
      }

      return {
        outcome: released ? 'removed' : 'skipped',
        sourceId: plan.stamp.sourceId,
        sessionId: plan.sessionId,
      };
    }
  }
}

// Conflicts that a second attempt can clear: two workers syncing one Source session.
const RETRYABLE_CONFLICTS = ['patient_treatment_plan_session_tenant_source_idx'];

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
    const outcome = await applyPlan(plan);

    if (outcome.outcome !== 'parked') {
      await treatmentSyncRepository.deleteParkedRecord(
        context.tenantId,
        'treatment-session',
        planStamp(plan)
      );
    }

    return { success: true, data: outcome };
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

    // A Visit delivers at most one Session of each plan, which no retry changes.
    if (constraint === 'patient_treatment_plan_session_tenant_plan_started_visit_idx') {
      return {
        success: false,
        errors: [
          `Source treatment session ${sourceId} would start a second session of its plan in one Visit.`,
        ],
        status: StatusCodes.UNPROCESSABLE_ENTITY,
      };
    }

    throw error;
  }
}
