import { StatusCodes } from 'http-status-codes';

import { getDatabaseError } from '../../app/api/lib/utils/db-errors';
import { applyPatientSyncCommand } from '../../app/api/lib/modules/patient-sync/commands/apply-patient-sync-command';
import {
  isSourceOperation,
  type SourceSyncContext,
} from '../../app/api/lib/modules/source-sync/schemas/source-sync-schema';
import { applyVisitSyncCommand } from '../../app/api/lib/modules/visit-sync/commands/apply-visit-sync-command';
import { releaseParkedVisitsCommand } from '../../app/api/lib/modules/visit-sync/commands/release-parked-visits-command';

// Conflicts from allocating a Visit Number or Queue Token, or from two workers writing the
// same Source record at once, clear on a second attempt; the rest are permanent.
const MAX_ATTEMPTS = 3;

type SourceSyncType = 'patients' | 'visits';

type Outcome = 'created' | 'updated' | 'removed' | 'skipped' | 'parked' | 'failed';

/**
 * One line per record, safe to log: it names the Source record and the outcome, never the
 * Patient's MRN or other content. `retryable` marks a failure that may clear on its own (the
 * database was unreachable, or conflicts outlasted every attempt), as opposed to one the
 * Source System has to fix (invalid content, an MRN that belongs to another Patient).
 */
type SourceSyncLogRecord = {
  level: 'info' | 'error';
  record: 'patient' | 'visit';
  sourceId: number | null;
  sourceVersion: number | null;
  operation: string | null;
  outcome: Outcome;
  emrId: number | null;
  retryable: boolean;
  errors: string[];
  releasedBy?: number;
};

type Applied =
  | {
      success: true;
      outcome: Exclude<Outcome, 'failed'>;
      emrId: number | null;
      mrn?: string | null;
    }
  | { success: false; errors: string[]; status?: number };

function field<T>(payload: unknown, name: string, guard: (value: unknown) => value is T) {
  if (payload === null || typeof payload !== 'object') {
    return null;
  }

  const value = (payload as Record<string, unknown>)[name];
  return guard(value) ? value : null;
}

/**
 * What to log for an unexpected error: its database error code and constraint, or else its
 * type. Never its message, which for a failed query carries the query's parameters, Patient
 * details included.
 */
export function describeError(error: unknown) {
  const dbError = getDatabaseError(error);

  if (dbError?.code) {
    const constraint = dbError.constraint ? ` on ${dbError.constraint}` : '';
    return `Database error ${dbError.code}${constraint}.`;
  }

  return `Unexpected ${error instanceof Error ? error.name : typeof error}.`;
}

const isNumber = (value: unknown): value is number => typeof value === 'number';

async function applyPatient(payload: unknown, context: SourceSyncContext): Promise<Applied> {
  const result = await applyPatientSyncCommand(payload, context);

  return result.success
    ? {
        success: true,
        outcome: result.data.outcome,
        emrId: result.data.patientId,
        mrn: result.data.mrn,
      }
    : result;
}

async function applyVisit(payload: unknown, context: SourceSyncContext): Promise<Applied> {
  const result = await applyVisitSyncCommand(payload, context);

  return result.success
    ? { success: true, outcome: result.data.outcome, emrId: result.data.visitId }
    : result;
}

/** Applies one record, retrying conflicts; never throws, so one record cannot stop a batch. */
async function applyWithRetry(
  apply: () => Promise<Applied>
): Promise<Applied & { retryable: boolean }> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const result = await apply();

      if (result.success) {
        return { ...result, retryable: false };
      }

      const conflict = result.status === StatusCodes.CONFLICT;

      if (!conflict || attempt >= MAX_ATTEMPTS) {
        return { ...result, retryable: conflict };
      }
    } catch (error) {
      return {
        success: false,
        errors: [describeError(error)],
        retryable: true,
      };
    }
  }
}

function logRecord(
  record: SourceSyncLogRecord['record'],
  payload: unknown,
  applied: Applied & { retryable: boolean }
): SourceSyncLogRecord {
  const base = {
    record,
    sourceId: field(payload, 'sourceId', isNumber),
    sourceVersion: field(payload, 'sourceVersion', isNumber),
    // Only an accepted operation is copied: a malformed record could carry Patient text here.
    operation: field(payload, 'operation', isSourceOperation),
  };

  return applied.success
    ? {
        ...base,
        level: 'info',
        outcome: applied.outcome,
        emrId: applied.emrId,
        retryable: false,
        errors: [],
      }
    : {
        ...base,
        level: 'error',
        outcome: 'failed',
        emrId: null,
        retryable: applied.retryable,
        errors: applied.errors,
      };
}

/** Applies the Visits parked for a Patient that has just been synced. */
async function releaseParkedVisits(
  patientSourceId: number,
  mrn: string | null,
  context: SourceSyncContext
): Promise<SourceSyncLogRecord[]> {
  try {
    const released = await releaseParkedVisitsCommand(patientSourceId, mrn, context);

    if (!released.success) {
      return [];
    }

    return released.data.map((visit) => ({
      ...logRecord(
        'visit',
        { sourceId: visit.sourceId },
        visit.success
          ? {
              success: true,
              outcome: visit.outcome.outcome,
              emrId: visit.outcome.visitId,
              retryable: false,
            }
          : { ...visit, retryable: visit.status === StatusCodes.CONFLICT }
      ),
      releasedBy: patientSourceId,
    }));
  } catch (error) {
    return [
      {
        level: 'error',
        record: 'visit',
        sourceId: null,
        sourceVersion: null,
        operation: null,
        outcome: 'failed',
        emrId: null,
        retryable: true,
        errors: [describeError(error)],
        releasedBy: patientSourceId,
      },
    ];
  }
}

/**
 * Applies one Source Sync record and returns what to log: the record's own line and, for a
 * Patient, one line per parked Visit that it released.
 */
export async function handleSourceSyncRecord(
  type: SourceSyncType,
  payload: unknown,
  context: SourceSyncContext
): Promise<SourceSyncLogRecord[]> {
  if (type === 'visits') {
    return [logRecord('visit', payload, await applyWithRetry(() => applyVisit(payload, context)))];
  }

  const applied = await applyWithRetry(() => applyPatient(payload, context));
  const patient = logRecord('patient', payload, applied);

  // A redelivered Patient is skipped as stale but still releases what waits for it, so a
  // release that failed part-way is finished on the next delivery. A skip with no Patient
  // behind it, such as a repeated removal of one the EMR never stored, releases nothing.
  if (
    !applied.success ||
    applied.outcome === 'removed' ||
    applied.emrId === null ||
    patient.sourceId === null
  ) {
    return [patient];
  }

  return [patient, ...(await releaseParkedVisits(patient.sourceId, applied.mrn ?? null, context))];
}
