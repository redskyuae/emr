import type { CommandResult } from '@/app/api/lib/utils/types';
import type { SourceSyncContext } from '../../source-sync/schemas/source-sync-schema';
import { consultationSyncRepository } from '../repository/consultation-sync-repository';
import type { ConsultationSyncOutcome } from '../schemas/consultation-sync-schema';
import {
  validateReleaseParkedConsultations,
  validateReleasePatientParkedConsultations,
} from '../validator/consultation-sync-validator';
import { applyConsultationSyncCommand } from './apply-consultation-sync-command';

type ReleasedConsultation =
  | { sourceId: number; success: true; outcome: ConsultationSyncOutcome }
  | { sourceId: number; success: false; errors: string[]; status?: number };

/**
 * Applies the Source Consultations parked for a Source Visit that Visit Sync has just brought
 * in. Each applied consultation leaves the parking table; one that still fails (its Visit has
 * no Doctor, say) stays parked and is tried again the next time the Visit syncs.
 */
export async function releaseParkedConsultationsCommand(
  visitSourceId: number,
  context: SourceSyncContext
): Promise<CommandResult<ReleasedConsultation[]>> {
  const validation = validateReleaseParkedConsultations(visitSourceId);

  if (!validation.success) {
    return validation;
  }

  const parked = await consultationSyncRepository.findParkedConsultationsForVisit(
    context.tenantId,
    validation.data.visitSourceId
  );
  const released: ReleasedConsultation[] = [];

  // One at a time, in the order they were parked, so two versions of one never race.
  for (const { sourceId, message } of parked) {
    const result = await applyConsultationSyncCommand(message, context);

    released.push(
      result.success
        ? { sourceId, success: true, outcome: result.data }
        : { sourceId, success: false, errors: result.errors, status: result.status }
    );
  }

  return { success: true, data: released };
}

/**
 * Applies the Source Consultations parked for any of a synced Patient's Visits. Visits found
 * through the Patient, not only those its delivery just released, so a Patient delivered again
 * finishes a release that failed after its Visits left parking.
 */
export async function releasePatientParkedConsultationsCommand(
  patientId: number,
  context: SourceSyncContext
): Promise<CommandResult<Array<{ visitSourceId: number; released: ReleasedConsultation[] }>>> {
  const validation = validateReleasePatientParkedConsultations(patientId);

  if (!validation.success) {
    return validation;
  }

  const visitSourceIds = await consultationSyncRepository.findParkedVisitSourceIdsForPatient(
    context.tenantId,
    validation.data.patientId
  );
  const visits: Array<{ visitSourceId: number; released: ReleasedConsultation[] }> = [];

  for (const visitSourceId of visitSourceIds) {
    const released = await releaseParkedConsultationsCommand(visitSourceId, context);

    if (released.success) {
      visits.push({ visitSourceId, released: released.data });
    }
  }

  return { success: true, data: visits };
}
