import { StatusCodes } from 'http-status-codes';

import { getDatabaseError } from '@/app/api/lib/utils/db-errors';
import type { CommandResult } from '@/app/api/lib/utils/types';
import { visitSyncRepository } from '../repository/visit-sync-repository';
import type {
  VisitSyncContext,
  VisitSyncOutcome,
  VisitSyncPlan,
} from '../schemas/visit-sync-schema';
import { validateVisitSync } from '../validator/visit-sync-validator';

function messageSourceId(plan: VisitSyncPlan) {
  return plan.action === 'skip' ? plan.sourceId : plan.stamp.sourceId;
}

async function applyPlan(plan: VisitSyncPlan): Promise<VisitSyncOutcome> {
  switch (plan.action) {
    case 'skip':
      return { outcome: 'skipped', sourceId: plan.sourceId, visitId: plan.visitId ?? null };
    case 'create': {
      const visitId = await visitSyncRepository.createSyncedVisit(
        plan.tenantId,
        plan.stamp,
        plan.values
      );
      return { outcome: 'created', sourceId: plan.stamp.sourceId, visitId };
    }
    case 'update': {
      const visitId = await visitSyncRepository.updateSyncedVisit(
        plan.tenantId,
        plan.visitId,
        plan.stamp,
        plan.values,
        plan.reallocateQueueToken
      );
      // Undefined means a newer message landed between validation and this write.
      return visitId === undefined
        ? { outcome: 'skipped', sourceId: plan.stamp.sourceId, visitId: plan.visitId }
        : { outcome: 'updated', sourceId: plan.stamp.sourceId, visitId };
    }
    case 'remove': {
      const removed = await visitSyncRepository.removeSyncedVisit(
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

const CONFLICT_MESSAGES: Record<string, (sourceId: number) => string> = {
  visit_tenant_source_idx: (sourceId) =>
    `Source Visit ${sourceId} was synced concurrently. Please retry.`,
  visit_active_patient_idx: (sourceId) =>
    `Source Visit ${sourceId} would give its Patient a second Active Visit.`,
  visit_tenant_visit_number_idx: () => 'Visit Number allocation conflicted. Please retry.',
  visit_doctor_day_token_idx: () => 'Queue Token allocation conflicted. Please retry.',
  visit_unassigned_day_token_idx: () => 'Queue Token allocation conflicted. Please retry.',
};

/** Applies one Visit Sync message from the Source System to the Tenant's Visits. */
export async function applyVisitSyncCommand(
  payload: unknown,
  context: VisitSyncContext
): Promise<CommandResult<VisitSyncOutcome>> {
  const validation = await validateVisitSync(payload, context);

  if (!validation.success) {
    return validation;
  }

  try {
    return { success: true, data: await applyPlan(validation.data) };
  } catch (error) {
    const dbError = getDatabaseError(error);
    const conflict =
      dbError?.code === '23505' ? CONFLICT_MESSAGES[dbError.constraint ?? ''] : undefined;

    if (conflict) {
      return {
        success: false,
        errors: [conflict(messageSourceId(validation.data))],
        status: StatusCodes.CONFLICT,
      };
    }

    throw error;
  }
}
