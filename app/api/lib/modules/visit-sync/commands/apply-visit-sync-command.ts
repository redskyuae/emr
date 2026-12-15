import { StatusCodes } from 'http-status-codes';

import { getDatabaseError } from '@/app/api/lib/utils/db-errors';
import type { CommandResult } from '@/app/api/lib/utils/types';
import { sourceSyncRepository } from '../../source-sync/repository/source-sync-repository';
import type { SourceSyncContext } from '../../source-sync/schemas/source-sync-schema';
import { visitSyncRepository } from '../repository/visit-sync-repository';
import type { VisitSyncOutcome, VisitSyncPlan } from '../schemas/visit-sync-schema';
import { validateVisitSync } from '../validator/visit-sync-validator';

function planStamp(plan: VisitSyncPlan) {
  return plan.action === 'park' ? plan.parked.stamp : plan.stamp;
}

// The EMR moved the Visit on while its Source Visit was being applied.
class VisitStatusChanged extends Error {}

async function applyPlan(plan: VisitSyncPlan): Promise<VisitSyncOutcome> {
  switch (plan.action) {
    case 'skip':
      return { outcome: 'skipped', sourceId: plan.stamp.sourceId, visitId: plan.visitId ?? null };
    case 'record-removal': {
      // An older or repeated removal changes nothing, so it counts as skipped.
      const recorded = await sourceSyncRepository.recordRemoval(plan.tenantId, 'visit', plan.stamp);
      return {
        outcome: recorded ? 'removed' : 'skipped',
        sourceId: plan.stamp.sourceId,
        visitId: null,
      };
    }
    case 'park':
      await visitSyncRepository.parkVisit(plan.tenantId, plan.parked);
      return { outcome: 'parked', sourceId: plan.parked.stamp.sourceId, visitId: null };
    case 'create': {
      const visitId = await visitSyncRepository.createSyncedVisit(
        plan.tenantId,
        plan.stamp,
        plan.values
      );
      return { outcome: 'created', sourceId: plan.stamp.sourceId, visitId };
    }
    case 'update': {
      const result = await visitSyncRepository.updateSyncedVisit(
        plan.tenantId,
        plan.visitId,
        plan.stamp,
        plan.values,
        plan.expectedStatus,
        plan.reallocateQueueToken
      );

      if (result === 'status-changed') {
        throw new VisitStatusChanged();
      }

      // Stale means a newer message landed between validation and this write.
      return {
        outcome: result === 'stale' ? 'skipped' : 'updated',
        sourceId: plan.stamp.sourceId,
        visitId: plan.visitId,
      };
    }
    case 'remove': {
      const removed = await visitSyncRepository.deleteSyncedVisit(
        plan.tenantId,
        plan.visitId,
        plan.stamp
      );
      return {
        outcome: removed ? 'removed' : 'skipped',
        sourceId: plan.stamp.sourceId,
        visitId: plan.visitId,
      };
    }
  }
}

/**
 * Applies a validated plan, and settles the parked versions of the Source Visit it makes
 * obsolete. A Visit parked for a missing Patient is checked once more after parking: a Patient
 * synced meanwhile (an Ably webhook request runs beside others) may have looked for parked
 * Visits before this one was parked.
 */
async function apply(
  plan: VisitSyncPlan,
  payload: unknown,
  context: SourceSyncContext
): Promise<VisitSyncOutcome> {
  const outcome = await applyPlan(plan);

  if (outcome.outcome === 'parked') {
    const again = await validateVisitSync(payload, context);
    return again.success && again.data.action !== 'park'
      ? apply(again.data, payload, context)
      : outcome;
  }

  // A version of this Source Visit parked earlier is now settled by this one.
  await visitSyncRepository.deleteParkedVisit(context.tenantId, planStamp(plan));
  return outcome;
}

// Conflicts that a second attempt can clear: two workers syncing one Source Visit, or two
// writers allocating the same Visit Number or Queue Token.
const RETRYABLE_CONFLICTS: Record<string, (sourceId: number) => string> = {
  visit_tenant_source_idx: (sourceId) =>
    `Source Visit ${sourceId} was synced concurrently. Please retry.`,
  visit_tenant_visit_number_idx: () => 'Visit Number allocation conflicted. Please retry.',
  visit_doctor_day_token_idx: () => 'Queue Token allocation conflicted. Please retry.',
  visit_unassigned_day_token_idx: () => 'Queue Token allocation conflicted. Please retry.',
};

// Conflicts with the Tenant's own data, which no retry changes (ADR 0031: one Active Visit).
const PERMANENT_CONFLICTS: Record<string, (sourceId: number) => string> = {
  visit_active_patient_idx: (sourceId) =>
    `Source Visit ${sourceId} would give its Patient a second Active Visit.`,
};

/** Applies one Visit Sync message from the Source System to the Tenant's Visits. */
export async function applyVisitSyncCommand(
  payload: unknown,
  context: SourceSyncContext
): Promise<CommandResult<VisitSyncOutcome>> {
  const validation = await validateVisitSync(payload, context);

  if (!validation.success) {
    return validation;
  }

  const plan = validation.data;

  try {
    return { success: true, data: await apply(plan, payload, context) };
  } catch (error) {
    const sourceId = planStamp(plan).sourceId;

    if (error instanceof VisitStatusChanged) {
      // A second attempt validates against the Visit Status the EMR now holds.
      return {
        success: false,
        errors: [`Visit for Source Visit ${sourceId} changed while it was synced. Please retry.`],
        status: StatusCodes.CONFLICT,
      };
    }

    const dbError = getDatabaseError(error);
    const constraint = dbError?.code === '23505' ? (dbError.constraint ?? '') : '';

    if (RETRYABLE_CONFLICTS[constraint]) {
      return {
        success: false,
        errors: [RETRYABLE_CONFLICTS[constraint](sourceId)],
        status: StatusCodes.CONFLICT,
      };
    }

    if (PERMANENT_CONFLICTS[constraint]) {
      return {
        success: false,
        errors: [PERMANENT_CONFLICTS[constraint](sourceId)],
        status: StatusCodes.UNPROCESSABLE_ENTITY,
      };
    }

    throw error;
  }
}
