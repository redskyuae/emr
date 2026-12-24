import { StatusCodes } from 'http-status-codes';

import { getDatabaseError } from '@/app/api/lib/utils/db-errors';
import type { CommandResult } from '@/app/api/lib/utils/types';
import type { SourceSyncContext } from '../../source-sync/schemas/source-sync-schema';
import { consultationSyncRepository } from '../repository/consultation-sync-repository';
import type {
  ConsultationSyncOutcome,
  ConsultationSyncPlan,
} from '../schemas/consultation-sync-schema';
import { validateConsultationSync } from '../validator/consultation-sync-validator';

// What changed on the Visit after the consultation was validated; validating again sees it.
const VISIT_CHANGES = {
  'visit-changed': (sourceId: number) =>
    `Source Consultation ${sourceId} met a change to its Visit meanwhile. Please retry.`,
  'diagnoses-changed': (sourceId: number) =>
    `Source Consultation ${sourceId} met Visit Diagnoses added to its Visit meanwhile. Please retry.`,
};

class VisitChangedError extends Error {
  constructor(readonly change: keyof typeof VISIT_CHANGES) {
    super(change);
  }
}

function planStamp(plan: ConsultationSyncPlan) {
  return plan.action === 'park' ? plan.parked.stamp : plan.stamp;
}

async function applyPlan(plan: ConsultationSyncPlan): Promise<ConsultationSyncOutcome> {
  switch (plan.action) {
    case 'skip':
      return { outcome: 'skipped', sourceId: plan.stamp.sourceId, noteId: plan.noteId ?? null };
    case 'record-removal': {
      // An older or repeated removal changes nothing, so it counts as skipped.
      const { removed, noteId } = await consultationSyncRepository.recordConsultationRemoval(
        plan.tenantId,
        plan.stamp
      );
      return { outcome: removed ? 'removed' : 'skipped', sourceId: plan.stamp.sourceId, noteId };
    }
    case 'park':
      await consultationSyncRepository.parkConsultation(plan.tenantId, plan.parked);
      return { outcome: 'parked', sourceId: plan.parked.stamp.sourceId, noteId: null };
    case 'write': {
      const { result, noteId } = await consultationSyncRepository.writeSyncedConsultation(
        plan.tenantId,
        plan.stamp,
        plan.values
      );
      if (result === 'visit-changed' || result === 'diagnoses-changed') {
        throw new VisitChangedError(result);
      }

      // Stale means a newer message landed between validation and this write.
      return {
        outcome: result === 'stale' ? 'skipped' : result,
        sourceId: plan.stamp.sourceId,
        noteId,
      };
    }
    case 'remove': {
      const removed = await consultationSyncRepository.deleteSyncedConsultation(
        plan.tenantId,
        plan.noteId,
        plan.stamp
      );
      return {
        outcome: removed ? 'removed' : 'skipped',
        sourceId: plan.stamp.sourceId,
        noteId: plan.noteId,
      };
    }
  }
}

/**
 * Applies a validated plan, and settles the parked versions of the Source Consultation it makes
 * obsolete. A consultation parked for a missing Visit is checked once more after parking: a
 * Visit synced meanwhile (an Ably webhook request runs beside others) may have looked for parked
 * consultations before this one was parked.
 */
async function apply(
  plan: ConsultationSyncPlan,
  payload: unknown,
  context: SourceSyncContext
): Promise<ConsultationSyncOutcome> {
  const outcome = await applyPlan(plan);

  if (outcome.outcome === 'parked') {
    const again = await validateConsultationSync(payload, context);
    return again.success && again.data.action !== 'park'
      ? apply(again.data, payload, context)
      : outcome;
  }

  // A version of this consultation parked earlier is now settled by this one.
  const removal = plan.action === 'remove' || plan.action === 'record-removal';
  await consultationSyncRepository.deleteParkedConsultation(
    context.tenantId,
    planStamp(plan),
    removal
  );
  return outcome;
}

// Conflicts that a second attempt can clear: two workers syncing one Source Consultation, or a
// Principal diagnosis entered on the Visit after it was validated (the retry makes it Secondary).
const RETRYABLE_CONFLICTS: Record<string, (sourceId: number) => string> = {
  clinical_note_tenant_source_idx: (sourceId) =>
    `Source Consultation ${sourceId} was synced concurrently. Please retry.`,
  visit_diagnosis_tenant_visit_principal_idx: (sourceId) =>
    `Source Consultation ${sourceId} met a Principal diagnosis added meanwhile. Please retry.`,
};

/** Applies one Consultation Sync message from the Source System to the Tenant's Visits. */
export async function applyConsultationSyncCommand(
  payload: unknown,
  context: SourceSyncContext
): Promise<CommandResult<ConsultationSyncOutcome>> {
  const validation = await validateConsultationSync(payload, context);

  if (!validation.success) {
    return validation;
  }

  const plan = validation.data;

  try {
    return { success: true, data: await apply(plan, payload, context) };
  } catch (error) {
    if (error instanceof VisitChangedError) {
      return {
        success: false,
        errors: [VISIT_CHANGES[error.change](planStamp(plan).sourceId)],
        status: StatusCodes.CONFLICT,
      };
    }

    const dbError = getDatabaseError(error);
    const constraint = dbError?.code === '23505' ? (dbError.constraint ?? '') : '';

    if (RETRYABLE_CONFLICTS[constraint]) {
      return {
        success: false,
        errors: [RETRYABLE_CONFLICTS[constraint](planStamp(plan).sourceId)],
        status: StatusCodes.CONFLICT,
      };
    }

    throw error;
  }
}
