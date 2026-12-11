import { StatusCodes } from 'http-status-codes';

import { getDatabaseError } from '@/app/api/lib/utils/db-errors';
import { applyPatientSyncCommand } from '../../patient-sync/commands/apply-patient-sync-command';
import { isSourceOperation, type SourceSyncContext } from '../schemas/source-sync-schema';
import { applyTreatmentSessionSyncCommand } from '../../treatment-sync/commands/apply-treatment-session-sync-command';
import { applyTreatmentSyncCommand } from '../../treatment-sync/commands/apply-treatment-sync-command';
import { releaseParkedTreatmentRecordsCommand } from '../../treatment-sync/commands/release-parked-treatment-records-command';
import { applyVisitSyncCommand } from '../../visit-sync/commands/apply-visit-sync-command';
import { releaseParkedVisitsCommand } from '../../visit-sync/commands/release-parked-visits-command';

// Conflicts from allocating a Visit Number or Queue Token, or from two workers writing the
// same Source record at once, clear on a second attempt; the rest are permanent.
const MAX_ATTEMPTS = 3;

type SourceSyncType = 'patients' | 'visits' | 'treatments' | 'treatment-sessions';

type RecordKind = 'patient' | 'visit' | 'treatment' | 'treatment-session';

type Outcome = 'created' | 'updated' | 'removed' | 'skipped' | 'parked' | 'failed';

/**
 * One line per record, safe to log: it names the Source record and the outcome, never the
 * Patient's MRN or other content. `retryable` marks a failure that may clear on its own (the
 * database was unreachable, or conflicts outlasted every attempt), as opposed to one the
 * Source System has to fix (invalid content, an MRN that belongs to another Patient).
 */
type SourceSyncLogRecord = {
  level: 'info' | 'error';
  record: RecordKind;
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

async function applyTreatment(payload: unknown, context: SourceSyncContext): Promise<Applied> {
  const result = await applyTreatmentSyncCommand(payload, context);

  return result.success
    ? { success: true, outcome: result.data.outcome, emrId: result.data.planId }
    : result;
}

async function applyTreatmentSession(
  payload: unknown,
  context: SourceSyncContext
): Promise<Applied> {
  const result = await applyTreatmentSessionSyncCommand(payload, context);

  return result.success
    ? { success: true, outcome: result.data.outcome, emrId: result.data.sessionId }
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

function releaseFailed(
  record: RecordKind,
  releasedBy: number,
  error: unknown
): SourceSyncLogRecord {
  return {
    level: 'error',
    record,
    sourceId: null,
    sourceVersion: null,
    operation: null,
    outcome: 'failed',
    emrId: null,
    retryable: true,
    errors: [describeError(error)],
    releasedBy,
  };
}

/**
 * Applies the records parked for one that has just synced: the treatments waiting for a
 * Patient (and then the sessions waiting for each of those), or the sessions waiting for a
 * treatment.
 */
async function releaseParkedTreatmentRecords(
  waitsFor: 'patient' | 'treatment',
  sourceId: number,
  mrn: string | null,
  context: SourceSyncContext
): Promise<SourceSyncLogRecord[]> {
  const record = waitsFor === 'patient' ? 'treatment' : 'treatment-session';

  try {
    const released = await releaseParkedTreatmentRecordsCommand(
      { waitsFor, sourceId, mrn },
      context
    );

    if (!released.success) {
      return [];
    }

    const lines: SourceSyncLogRecord[] = [];

    for (const item of released.data) {
      lines.push({
        ...logRecord(
          record,
          { sourceId: item.sourceId },
          item.success
            ? { success: true, outcome: item.outcome, emrId: item.emrId, retryable: false }
            : { ...item, retryable: item.status === StatusCodes.CONFLICT }
        ),
        releasedBy: sourceId,
      });

      // A treatment that has just arrived lets the sessions waiting for it in too.
      if (waitsFor === 'patient' && item.success && item.emrId !== null) {
        lines.push(
          ...(await releaseParkedTreatmentRecords('treatment', item.sourceId, null, context))
        );
      }
    }

    return lines;
  } catch (error) {
    return [releaseFailed(record, sourceId, error)];
  }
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
    return [releaseFailed('visit', patientSourceId, error)];
  }
}

/**
 * Applies one Source Sync record and returns what to log: the record's own line and one line
 * per parked record it released (a Patient releases Visits and treatments, a treatment its
 * sessions).
 */
export async function handleSourceSyncRecord(
  type: SourceSyncType,
  payload: unknown,
  context: SourceSyncContext
): Promise<SourceSyncLogRecord[]> {
  if (type === 'visits') {
    return [logRecord('visit', payload, await applyWithRetry(() => applyVisit(payload, context)))];
  }

  if (type === 'treatment-sessions') {
    const applied = await applyWithRetry(() => applyTreatmentSession(payload, context));
    return [logRecord('treatment-session', payload, applied)];
  }

  if (type === 'treatments') {
    const applied = await applyWithRetry(() => applyTreatment(payload, context));
    const treatment = logRecord('treatment', payload, applied);

    // As for a Patient, a redelivered treatment still releases what waits for it.
    if (
      !applied.success ||
      applied.outcome === 'removed' ||
      applied.outcome === 'parked' ||
      applied.emrId === null ||
      treatment.sourceId === null
    ) {
      return [treatment];
    }

    return [
      treatment,
      ...(await releaseParkedTreatmentRecords('treatment', treatment.sourceId, null, context)),
    ];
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

  const mrn = applied.mrn ?? null;

  return [
    patient,
    ...(await releaseParkedVisits(patient.sourceId, mrn, context)),
    ...(await releaseParkedTreatmentRecords('patient', patient.sourceId, mrn, context)),
  ];
}
