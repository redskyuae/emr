import type { CommandResult } from '@/app/api/lib/utils/types';
import type { SourceSyncContext } from '../../source-sync/schemas/source-sync-schema';
import { treatmentSyncRepository } from '../repository/treatment-sync-repository';
import { validateReleaseParkedTreatmentRecords } from '../validator/treatment-sync-validator';
import { applyTreatmentSessionSyncCommand } from './apply-treatment-session-sync-command';
import { applyTreatmentSyncCommand } from './apply-treatment-sync-command';

type Outcome = 'created' | 'updated' | 'removed' | 'skipped' | 'parked';

type ReleasedRecord =
  | {
      sourceId: number;
      success: true;
      outcome: Outcome;
      emrId: number | null;
    }
  | { sourceId: number; success: false; errors: string[]; status?: number };

/**
 * Applies the Source records parked for a record that has just synced: the treatments waiting
 * for a Patient, or the sessions waiting for a treatment. Each applied record leaves the
 * parking table; one that fails or still has to wait stays parked for the next time.
 */
export async function releaseParkedTreatmentRecordsCommand(
  input: { waitsFor: 'patient' | 'treatment'; sourceId: number; mrn: string | null },
  context: SourceSyncContext
): Promise<CommandResult<ReleasedRecord[]>> {
  const validation = validateReleaseParkedTreatmentRecords(input);

  if (!validation.success) return validation;

  const { waitsFor, sourceId, mrn } = validation.data;
  const parked = await treatmentSyncRepository.findParkedWaitingFor(
    context.tenantId,
    waitsFor,
    sourceId,
    mrn
  );
  const released: ReleasedRecord[] = [];

  // One at a time, in the order they were parked, so two versions of a record never race.
  for (const record of parked) {
    if (waitsFor === 'patient') {
      const result = await applyTreatmentSyncCommand(record.message, context);
      released.push(
        result.success
          ? {
              sourceId: record.sourceId,
              success: true,
              outcome: result.data.outcome,
              emrId: result.data.planId,
            }
          : {
              sourceId: record.sourceId,
              success: false,
              errors: result.errors,
              status: result.status,
            }
      );
    } else {
      const result = await applyTreatmentSessionSyncCommand(record.message, context);
      released.push(
        result.success
          ? {
              sourceId: record.sourceId,
              success: true,
              outcome: result.data.outcome,
              emrId: result.data.sessionId,
            }
          : {
              sourceId: record.sourceId,
              success: false,
              errors: result.errors,
              status: result.status,
            }
      );
    }
  }

  return { success: true, data: released };
}
