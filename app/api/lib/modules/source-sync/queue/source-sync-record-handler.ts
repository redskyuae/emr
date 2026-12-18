import { StatusCodes } from 'http-status-codes';

import { describeError } from '@/app/api/lib/utils/db-errors';
import { applyConsultationSyncCommand } from '../../consultation-sync/commands/apply-consultation-sync-command';
import {
  releaseParkedConsultationsCommand,
  releasePatientParkedConsultationsCommand,
} from '../../consultation-sync/commands/release-parked-consultations-command';
import { applyPatientSyncCommand } from '../../patient-sync/commands/apply-patient-sync-command';
import { isSourceOperation, type SourceSyncContext } from '../schemas/source-sync-schema';
import { applyTreatmentSessionSyncCommand } from '../../treatment-sync/commands/apply-treatment-session-sync-command';
import { applyTreatmentSyncCommand } from '../../treatment-sync/commands/apply-treatment-sync-command';
import { linkPatientSourceVisitSessionsCommand } from '../../treatment-sync/commands/link-patient-source-visit-sessions-command';
import { linkSourceVisitSessionsCommand } from '../../treatment-sync/commands/link-source-visit-sessions-command';
import { releaseParkedTreatmentRecordsCommand } from '../../treatment-sync/commands/release-parked-treatment-records-command';
import { applyVisitSyncCommand } from '../../visit-sync/commands/apply-visit-sync-command';
import { releaseParkedVisitsCommand } from '../../visit-sync/commands/release-parked-visits-command';

// Conflicts from allocating a Visit Number or Queue Token, or from two workers writing the
// same Source record at once, clear on a second attempt; the rest are permanent.
const MAX_ATTEMPTS = 3;

type SourceSyncType = 'patients' | 'visits' | 'treatments' | 'treatment-sessions' | 'consultations';

type RecordKind = 'patient' | 'visit' | 'treatment' | 'treatment-session' | 'consultation';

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

async function applyConsultation(payload: unknown, context: SourceSyncContext): Promise<Applied> {
  const result = await applyConsultationSyncCommand(payload, context);

  return result.success
    ? { success: true, outcome: result.data.outcome, emrId: result.data.noteId }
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
 * Patient and the sessions waiting for that Patient's treatments, or the sessions waiting for
 * a treatment. Each released record logs a line naming the record whose sync released it.
 */
async function releaseParkedTreatmentRecords(
  waitsFor: 'patient' | 'treatment',
  sourceId: number,
  mrn: string | null,
  context: SourceSyncContext
): Promise<SourceSyncLogRecord[]> {
  try {
    const released = await releaseParkedTreatmentRecordsCommand(
      { waitsFor, sourceId, mrn },
      context
    );

    if (!released.success) {
      return [];
    }

    return released.data.map((item) => ({
      ...logRecord(
        item.record,
        { sourceId: item.sourceId },
        item.success
          ? { success: true, outcome: item.outcome, emrId: item.emrId, retryable: false }
          : item
      ),
      releasedBy: item.releasedBy,
    }));
  } catch (error) {
    return [
      releaseFailed(waitsFor === 'patient' ? 'treatment' : 'treatment-session', sourceId, error),
    ];
  }
}

/**
 * Links the sessions the Source System completed in a Visit to it once Visit Sync has it: a
 * session can arrive before its Visit.
 */
async function linkSourceVisitSessions(
  visitSourceId: number,
  context: SourceSyncContext
): Promise<SourceSyncLogRecord[]> {
  try {
    const linked = await linkSourceVisitSessionsCommand({ visitSourceId }, context);

    if (!linked.success) {
      return [];
    }

    return linkedLines(visitSourceId, linked.data);
  } catch (error) {
    return [releaseFailed('treatment-session', visitSourceId, error)];
  }
}

function linkedLines(visitSourceId: number, sessionSourceIds: number[]): SourceSyncLogRecord[] {
  return sessionSourceIds.map((sessionSourceId) => ({
    ...logRecord(
      'treatment-session',
      { sourceId: sessionSourceId },
      { success: true, outcome: 'updated', emrId: null, retryable: false }
    ),
    releasedBy: visitSourceId,
  }));
}

/**
 * Links a synced Patient's Source-completed sessions to the Visits the EMR now has for them:
 * those its parked Visits just brought in, and any whose link failed on an earlier delivery.
 */
async function linkPatientSourceVisitSessions(
  patientSourceId: number,
  context: SourceSyncContext
): Promise<SourceSyncLogRecord[]> {
  try {
    const linked = await linkPatientSourceVisitSessionsCommand({ patientSourceId }, context);

    if (!linked.success) {
      return [];
    }

    return linked.data.flatMap((visit) => linkedLines(visit.visitSourceId, visit.sessionSourceIds));
  } catch (error) {
    return [releaseFailed('treatment-session', patientSourceId, error)];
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

type ReleasedConsultation = Extract<
  Awaited<ReturnType<typeof releaseParkedConsultationsCommand>>,
  { success: true }
>['data'][number];

function releasedConsultationLine(
  visitSourceId: number,
  consultation: ReleasedConsultation
): SourceSyncLogRecord {
  return {
    ...logRecord(
      'consultation',
      { sourceId: consultation.sourceId },
      consultation.success
        ? {
            success: true,
            outcome: consultation.outcome.outcome,
            emrId: consultation.outcome.noteId,
            retryable: false,
          }
        : { ...consultation, retryable: consultation.status === StatusCodes.CONFLICT }
    ),
    releasedBy: visitSourceId,
  };
}

/**
 * Applies the consultations parked for a Source Visit that Visit Sync has just applied: a
 * consultation can arrive before its Visit.
 */
async function releaseParkedConsultations(
  visitSourceId: number,
  context: SourceSyncContext
): Promise<SourceSyncLogRecord[]> {
  try {
    const released = await releaseParkedConsultationsCommand(visitSourceId, context);

    if (!released.success) {
      return [];
    }

    return released.data.map((consultation) =>
      releasedConsultationLine(visitSourceId, consultation)
    );
  } catch (error) {
    return [releaseFailed('consultation', visitSourceId, error)];
  }
}

/**
 * Applies the consultations parked for any of a synced Patient's Visits: those its parked
 * Visits just brought in, and any whose release failed on an earlier delivery.
 */
async function releasePatientParkedConsultations(
  patientSourceId: number,
  patientId: number,
  context: SourceSyncContext
): Promise<SourceSyncLogRecord[]> {
  try {
    const released = await releasePatientParkedConsultationsCommand(patientId, context);

    if (!released.success) {
      return [];
    }

    return released.data.flatMap((visit) =>
      visit.released.map((consultation) =>
        releasedConsultationLine(visit.visitSourceId, consultation)
      )
    );
  } catch (error) {
    return [releaseFailed('consultation', patientSourceId, error)];
  }
}

/**
 * Applies one Source Sync record and returns what to log: the record's own line and one line
 * per parked record it released (a Patient releases Visits, their consultations and
 * treatments, a Visit its consultations, a treatment its sessions).
 */
export async function handleSourceSyncRecord(
  type: SourceSyncType,
  payload: unknown,
  context: SourceSyncContext
): Promise<SourceSyncLogRecord[]> {
  if (type === 'visits') {
    const applied = await applyWithRetry(() => applyVisit(payload, context));
    const visit = logRecord('visit', payload, applied);

    if (
      !applied.success ||
      applied.outcome === 'removed' ||
      applied.outcome === 'parked' ||
      applied.emrId === null ||
      visit.sourceId === null
    ) {
      return [visit];
    }

    return [
      visit,
      ...(await linkSourceVisitSessions(visit.sourceId, context)),
      ...(await releaseParkedConsultations(visit.sourceId, context)),
    ];
  }

  if (type === 'consultations') {
    const applied = await applyWithRetry(() => applyConsultation(payload, context));
    return [logRecord('consultation', payload, applied)];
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
    ...(await linkPatientSourceVisitSessions(patient.sourceId, context)),
    ...(await releasePatientParkedConsultations(patient.sourceId, applied.emrId, context)),
    ...(await releaseParkedTreatmentRecords('patient', patient.sourceId, mrn, context)),
  ];
}
