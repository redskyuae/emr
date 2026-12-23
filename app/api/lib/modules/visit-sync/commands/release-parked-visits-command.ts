import type { CommandResult } from '@/app/api/lib/utils/types';
import type { SourceSyncContext } from '../../source-sync/schemas/source-sync-schema';
import { visitSyncRepository } from '../repository/visit-sync-repository';
import type { VisitSyncOutcome } from '../schemas/visit-sync-schema';
import { validateReleaseParkedVisits } from '../validator/visit-sync-validator';
import { applyVisitSyncCommand } from './apply-visit-sync-command';

type ReleasedVisit =
  | { sourceId: number; success: true; outcome: VisitSyncOutcome }
  | { sourceId: number; success: false; errors: string[]; status?: number };

/**
 * Applies the Source Visits parked for a Patient that Patient Sync has just brought in. Each
 * applied Visit leaves the parking table; one that still fails (an unknown Doctor, say) stays
 * parked and is tried again the next time this Patient syncs.
 */
export async function releaseParkedVisitsCommand(
  patientSourceId: number,
  mrn: string | null,
  context: SourceSyncContext
): Promise<CommandResult<ReleasedVisit[]>> {
  const validation = validateReleaseParkedVisits(patientSourceId, mrn);

  if (!validation.success) {
    return validation;
  }

  const parked = await visitSyncRepository.findParkedVisitsForPatient(
    context.tenantId,
    validation.data.patientSourceId,
    validation.data.mrn
  );
  const released: ReleasedVisit[] = [];

  // One at a time, in the order they were parked, so two versions of a Visit never race.
  for (const { sourceId, message } of parked) {
    const result = await applyVisitSyncCommand(message, context);

    released.push(
      result.success
        ? { sourceId, success: true, outcome: result.data }
        : { sourceId, success: false, errors: result.errors, status: result.status }
    );
  }

  return { success: true, data: released };
}
