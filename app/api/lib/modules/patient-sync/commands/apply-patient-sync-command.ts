import { StatusCodes } from 'http-status-codes';

import { getDatabaseError } from '@/app/api/lib/utils/db-errors';
import type { CommandResult } from '@/app/api/lib/utils/types';
import { sourceSyncRepository } from '../../source-sync/repository/source-sync-repository';
import type { SourceSyncContext } from '../../source-sync/schemas/source-sync-schema';
import { patientSyncRepository } from '../repository/patient-sync-repository';
import type { PatientSyncOutcome, PatientSyncPlan } from '../schemas/patient-sync-schema';
import { validatePatientSync } from '../validator/patient-sync-validator';

async function applyPlan(plan: PatientSyncPlan): Promise<PatientSyncOutcome> {
  const sourceId = plan.stamp.sourceId;

  switch (plan.action) {
    case 'skip':
      return {
        outcome: 'skipped',
        sourceId,
        patientId: plan.patientId ?? null,
        mrn: plan.mrn ?? null,
      };
    case 'record-removal': {
      // An older or repeated removal changes nothing, so it counts as skipped.
      const recorded = await sourceSyncRepository.recordRemoval(
        plan.tenantId,
        'patient',
        plan.stamp
      );
      return { outcome: recorded ? 'removed' : 'skipped', sourceId, patientId: null, mrn: null };
    }
    case 'create': {
      const patientId = await patientSyncRepository.createSyncedPatient(
        plan.tenantId,
        plan.stamp,
        plan.values
      );
      return { outcome: 'created', sourceId, patientId, mrn: plan.values.mrn };
    }
    case 'update': {
      const patientId = await patientSyncRepository.updateSyncedPatient(
        plan.tenantId,
        plan.patientId,
        plan.stamp,
        plan.values
      );
      // Undefined means a newer message landed between validation and this write.
      return patientId === undefined
        ? { outcome: 'skipped', sourceId, patientId: plan.patientId, mrn: null }
        : { outcome: 'updated', sourceId, patientId, mrn: plan.values.mrn };
    }
    case 'remove': {
      const removed = await patientSyncRepository.removeSyncedPatient(
        plan.tenantId,
        plan.patientId,
        plan.stamp
      );
      return {
        outcome: removed ? 'removed' : 'skipped',
        sourceId,
        patientId: plan.patientId,
        mrn: null,
      };
    }
  }
}

// A Patient registered under the same MRN while the message was validated only becomes
// visible once that registration commits; validating once more lets the sync take it over,
// or refuse it as a real conflict.
const MRN_CONFLICT_ATTEMPTS = 2;

async function validateAndApply(
  payload: unknown,
  context: SourceSyncContext,
  isLastAttempt: boolean
): Promise<CommandResult<PatientSyncOutcome> | 'revalidate'> {
  const validation = await validatePatientSync(payload, context);

  if (!validation.success) {
    return validation;
  }

  try {
    return { success: true, data: await applyPlan(validation.data) };
  } catch (error) {
    const dbError = getDatabaseError(error);
    const constraint = dbError?.code === '23505' ? dbError.constraint : undefined;
    const sourceId = validation.data.stamp.sourceId;

    switch (constraint) {
      // Two workers synced one Source Patient at once; a second attempt sees the winner.
      case 'patient_tenant_source_idx':
        return {
          success: false,
          errors: [`Source Patient ${sourceId} was synced concurrently. Please retry.`],
          status: StatusCodes.CONFLICT,
        };
      case 'patient_tenant_mrn_idx':
        return isLastAttempt
          ? {
              success: false,
              errors: [`Source Patient ${sourceId} has an MRN that belongs to another Patient.`],
              status: StatusCodes.UNPROCESSABLE_ENTITY,
            }
          : 'revalidate';
      case 'patient_tenant_emirates_id_idx':
        return {
          success: false,
          errors: [
            `Source Patient ${sourceId} has an Emirates ID that belongs to another Patient.`,
          ],
          status: StatusCodes.UNPROCESSABLE_ENTITY,
        };
      default:
        throw error;
    }
  }
}

/** Applies one Patient Sync message from the Source System to the Tenant's Patients. */
export async function applyPatientSyncCommand(
  payload: unknown,
  context: SourceSyncContext
): Promise<CommandResult<PatientSyncOutcome>> {
  for (let attempt = 1; ; attempt += 1) {
    const result = await validateAndApply(payload, context, attempt >= MRN_CONFLICT_ATTEMPTS);

    if (result !== 'revalidate') {
      return result;
    }
  }
}
