import { StatusCodes } from 'http-status-codes';

import { describeError } from '@/app/api/lib/utils/db-errors';
import type { CommandResult } from '@/app/api/lib/utils/types';
import type { SourceSyncContext } from '../../source-sync/schemas/source-sync-schema';
import { treatmentSyncRepository } from '../repository/treatment-sync-repository';
import { validateReleaseParkedTreatmentRecords } from '../validator/treatment-sync-validator';
import { applyTreatmentSessionSyncCommand } from './apply-treatment-session-sync-command';
import { applyTreatmentSyncCommand } from './apply-treatment-sync-command';

type Outcome = 'created' | 'updated' | 'removed' | 'skipped' | 'parked';

type ReleasedRecord = {
  record: 'treatment' | 'treatment-session';
  sourceId: number;
  // The Source record whose sync released this one.
  releasedBy: number;
} & (
  | { success: true; outcome: Outcome; emrId: number | null }
  | { success: false; errors: string[]; retryable: boolean }
);

type Applied =
  | { success: true; data: { outcome: Outcome; emrId: number | null } }
  | { success: false; errors: string[]; status?: number };

/**
 * Applies one parked record. A failure, thrown or returned, is recorded rather than raised, so
 * records already applied keep their results and the ones after it still run. A thrown error
 * or a conflict may clear on its own and is retryable.
 */
async function releaseOne(
  record: ReleasedRecord['record'],
  parked: { sourceId: number; message: unknown },
  releasedBy: number,
  apply: (message: unknown) => Promise<Applied>
): Promise<ReleasedRecord> {
  const base = { record, sourceId: parked.sourceId, releasedBy };

  try {
    const result = await apply(parked.message);

    return result.success
      ? { ...base, success: true, ...result.data }
      : {
          ...base,
          success: false,
          errors: result.errors,
          retryable: result.status === StatusCodes.CONFLICT,
        };
  } catch (error) {
    return { ...base, success: false, errors: [describeError(error)], retryable: true };
  }
}

async function applyTreatment(message: unknown, context: SourceSyncContext): Promise<Applied> {
  const result = await applyTreatmentSyncCommand(message, context);

  return result.success
    ? { success: true, data: { outcome: result.data.outcome, emrId: result.data.planId } }
    : result;
}

async function applySession(message: unknown, context: SourceSyncContext): Promise<Applied> {
  const result = await applyTreatmentSessionSyncCommand(message, context);

  return result.success
    ? { success: true, data: { outcome: result.data.outcome, emrId: result.data.sessionId } }
    : result;
}

/** Applies the sessions parked for one Source treatment, in the order they were parked. */
async function releaseSessions(treatmentSourceId: number, context: SourceSyncContext) {
  const parked = await treatmentSyncRepository.findParkedWaitingFor(
    context.tenantId,
    'treatment',
    treatmentSourceId,
    null
  );
  const released: ReleasedRecord[] = [];

  for (const session of parked) {
    released.push(
      await releaseOne('treatment-session', session, treatmentSourceId, (message) =>
        applySession(message, context)
      )
    );
  }

  return released;
}

/**
 * Applies the Source records parked for a record that has just synced. For a treatment, the
 * sessions waiting for it. For a Patient, the treatments waiting for it, and then the sessions
 * waiting for any of the Patient's synced treatments: those released now, and those released
 * on an earlier sync whose sessions did not all go through. Each applied record leaves the
 * parking table; one that fails or still has to wait stays parked for the next time.
 */
export async function releaseParkedTreatmentRecordsCommand(
  input: { waitsFor: 'patient' | 'treatment'; sourceId: number; mrn: string | null },
  context: SourceSyncContext
): Promise<CommandResult<ReleasedRecord[]>> {
  const validation = validateReleaseParkedTreatmentRecords(input);

  if (!validation.success) return validation;

  const { waitsFor, sourceId, mrn } = validation.data;

  if (waitsFor === 'treatment') {
    return { success: true, data: await releaseSessions(sourceId, context) };
  }

  const { tenantId } = context;
  const parked = await treatmentSyncRepository.findParkedWaitingFor(
    tenantId,
    'patient',
    sourceId,
    mrn
  );
  const released: ReleasedRecord[] = [];

  // One at a time, in the order they were parked, so two versions of a record never race.
  for (const treatment of parked) {
    released.push(
      await releaseOne('treatment', treatment, sourceId, (message) =>
        applyTreatment(message, context)
      )
    );
  }

  const patientId = await treatmentSyncRepository.findPatientIdBySourceId(tenantId, sourceId);

  if (patientId !== undefined) {
    const treatments = await treatmentSyncRepository.findTreatmentsWithParkedSessions(
      tenantId,
      patientId
    );

    for (const treatmentSourceId of treatments) {
      released.push(...(await releaseSessions(treatmentSourceId, context)));
    }
  }

  return { success: true, data: released };
}
