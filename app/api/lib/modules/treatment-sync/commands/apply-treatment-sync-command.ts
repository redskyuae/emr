import { StatusCodes } from 'http-status-codes';

import { getDatabaseError } from '@/app/api/lib/utils/db-errors';
import type { CommandResult } from '@/app/api/lib/utils/types';
import { sourceSyncRepository } from '../../source-sync/repository/source-sync-repository';
import type { SourceSyncContext } from '../../source-sync/schemas/source-sync-schema';
import { treatmentSyncRepository } from '../repository/treatment-sync-repository';
import type { TreatmentSyncOutcome, TreatmentSyncPlan } from '../schemas/treatment-sync-schema';
import { validateTreatmentSync } from '../validator/treatment-sync-validator';

function planStamp(plan: TreatmentSyncPlan) {
  return plan.action === 'park' ? plan.parked.stamp : plan.stamp;
}

// A session the new session count would drop is in use, which no retry changes.
class SessionsInUse extends Error {}

async function applyPlan(plan: TreatmentSyncPlan): Promise<TreatmentSyncOutcome> {
  switch (plan.action) {
    case 'skip':
      return { outcome: 'skipped', sourceId: plan.stamp.sourceId, planId: plan.planId ?? null };
    case 'record-removal': {
      // An older or repeated removal changes nothing, so it counts as skipped.
      const recorded = await sourceSyncRepository.recordRemoval(
        plan.tenantId,
        'treatment',
        plan.stamp
      );
      return {
        outcome: recorded ? 'removed' : 'skipped',
        sourceId: plan.stamp.sourceId,
        planId: null,
      };
    }
    case 'park':
      await treatmentSyncRepository.parkRecord(plan.tenantId, plan.parked);
      return { outcome: 'parked', sourceId: plan.parked.stamp.sourceId, planId: null };
    case 'create': {
      const planId = await treatmentSyncRepository.createSyncedPlan(
        plan.tenantId,
        plan.stamp,
        plan.values
      );
      return { outcome: 'created', sourceId: plan.stamp.sourceId, planId };
    }
    case 'update': {
      const result = await treatmentSyncRepository.updateSyncedPlan(
        plan.tenantId,
        plan.planId,
        plan.stamp,
        plan.values
      );

      if (result === 'sessions-in-use') throw new SessionsInUse();

      // A booking ends, so the change waits for the Patient's next sync instead of failing.
      if (result === 'sessions-booked') {
        await treatmentSyncRepository.parkRecord(plan.tenantId, plan.deferred);
        return { outcome: 'parked', sourceId: plan.stamp.sourceId, planId: plan.planId };
      }

      // Stale means a newer message landed between validation and this write.
      return {
        outcome: result === 'stale' ? 'skipped' : 'updated',
        sourceId: plan.stamp.sourceId,
        planId: plan.planId,
      };
    }
    case 'remove': {
      const removed = await treatmentSyncRepository.deleteSyncedPlan(
        plan.tenantId,
        plan.planId,
        plan.stamp
      );
      return {
        outcome: removed ? 'removed' : 'skipped',
        sourceId: plan.stamp.sourceId,
        planId: plan.planId,
      };
    }
  }
}

/**
 * Applies a validated plan, and settles the parked versions of the Source treatment it makes
 * obsolete. A treatment parked for a missing Patient is checked once more after parking: a
 * Patient synced meanwhile may have looked for parked treatments before this one was parked.
 */
async function apply(
  plan: TreatmentSyncPlan,
  payload: unknown,
  context: SourceSyncContext
): Promise<TreatmentSyncOutcome> {
  const outcome = await applyPlan(plan);

  if (outcome.outcome === 'parked') {
    if (plan.action !== 'park') return outcome;

    const again = await validateTreatmentSync(payload, context);
    return again.success && again.data.action !== 'park'
      ? apply(again.data, payload, context)
      : outcome;
  }

  const settledBy =
    plan.action === 'remove' || plan.action === 'record-removal' ? 'removal' : 'upsert';
  await treatmentSyncRepository.deleteParkedRecord(
    context.tenantId,
    'treatment',
    planStamp(plan),
    settledBy
  );

  return outcome;
}

/** Applies one Treatment Sync message from the Source System to the Tenant's Patient Treatment Plans. */
export async function applyTreatmentSyncCommand(
  payload: unknown,
  context: SourceSyncContext
): Promise<CommandResult<TreatmentSyncOutcome>> {
  const validation = await validateTreatmentSync(payload, context);

  if (!validation.success) return validation;

  const plan = validation.data;
  const sourceId = planStamp(plan).sourceId;

  try {
    return { success: true, data: await apply(plan, payload, context) };
  } catch (error) {
    if (error instanceof SessionsInUse) {
      return {
        success: false,
        errors: [
          `Source treatment ${sourceId} has fewer sessions than its plan has started, completed or synced.`,
        ],
        status: StatusCodes.UNPROCESSABLE_ENTITY,
      };
    }

    const dbError = getDatabaseError(error);

    // Two workers syncing one Source treatment at once; a second attempt sees the other's plan.
    if (
      dbError?.code === '23505' &&
      dbError.constraint === 'patient_treatment_plan_tenant_source_idx'
    ) {
      return {
        success: false,
        errors: [`Source treatment ${sourceId} was synced concurrently. Please retry.`],
        status: StatusCodes.CONFLICT,
      };
    }

    throw error;
  }
}
