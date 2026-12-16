import { z } from 'zod';

import {
  flag,
  optionalText,
  sourceDateTime,
  sourceIdentifier,
  sourceRecordSchema,
  type SourceStamp,
} from '../../source-sync/schemas/source-sync-schema';

// A plan is created with one session row per planned session, so the count is bounded.
export const MAX_TOTAL_SESSIONS = 500;

const mrnField = optionalText('mrn').refine(
  (value) => value === null || value.length <= 20,
  'mrn must be at most 20 characters.'
);

// Only the fields the EMR stores are validated. The Source System also sends
// primaryVisitSourceId, startVisitSourceId, endVisitSourceId and detail; those are dropped so a
// value the EMR never reads cannot reject a treatment.
const sourceTreatmentSchema = z
  .object(
    {
      patientSourceId: sourceIdentifier('patientSourceId'),
      mrn: mrnField,
      // The Source Visit the treatment was assigned in.
      visitSourceId: sourceIdentifier('visitSourceId')
        .nullable()
        .optional()
        .transform((value) => value ?? null),
      treatmentCode: optionalText('treatmentCode'),
      treatmentName: optionalText('treatmentName'),
      // 0 or empty means the treatment has no sessions: Treatment Sync skips it.
      totalSessions: z
        .number({ error: 'totalSessions must be a whole number.' })
        .int('totalSessions must be a whole number.')
        .min(0, 'totalSessions must not be negative.')
        .max(MAX_TOTAL_SESSIONS, `totalSessions must be at most ${MAX_TOTAL_SESSIONS}.`)
        .nullish()
        .transform((value) => value ?? 0),
      status: z.enum(['NotStarted', 'InProgress', 'Completed', 'Stopped'], {
        error: 'status must be NotStarted, InProgress, Completed or Stopped.',
      }),
      isActive: flag('isActive'),
      assignedAt: sourceDateTime('assignedAt'),
    },
    { error: 'data must be a Source treatment object.' }
  )
  .refine((value) => value.treatmentCode !== null || value.treatmentName !== null, {
    message: 'treatmentCode or treatmentName is required.',
  });

export type SourceTreatment = z.infer<typeof sourceTreatmentSchema>;

export const treatmentSyncMessageSchema = sourceRecordSchema(sourceTreatmentSchema);

// Only the fields the EMR stores are validated; therapistName is dropped, as the EMR records no
// Therapist on a Patient Treatment Plan Session.
const sourceTreatmentSessionSchema = z.object(
  {
    treatmentSourceId: sourceIdentifier('treatmentSourceId'),
    patientSourceId: sourceIdentifier('patientSourceId'),
    mrn: mrnField,
    visitSourceId: sourceIdentifier('visitSourceId').nullable().optional(),
    sessionNumber: z
      .number({ error: 'sessionNumber must be a positive integer.' })
      .int('sessionNumber must be a positive integer.')
      .positive('sessionNumber must be a positive integer.')
      .max(MAX_TOTAL_SESSIONS, `sessionNumber must be at most ${MAX_TOTAL_SESSIONS}.`),
    status: z
      .enum(['Scheduled', 'InProgress', 'Completed', 'Cancelled'], {
        error: 'status must be Scheduled, InProgress, Completed or Cancelled.',
      })
      .nullable()
      .optional(),
    sessionDate: sourceDateTime('sessionDate'),
    startTime: sourceDateTime('startTime'),
    endTime: sourceDateTime('endTime'),
    duration: z
      .number({ error: 'duration must be a non-negative integer.' })
      .int('duration must be a non-negative integer.')
      .nonnegative('duration must be a non-negative integer.')
      .max(1440, 'duration must be at most 1440.')
      .nullable()
      .optional(),
    isActive: flag('isActive'),
  },
  { error: 'data must be a Source treatment session object.' }
);

export type SourceTreatmentSession = z.infer<typeof sourceTreatmentSessionSchema>;

export const treatmentSessionSyncMessageSchema = sourceRecordSchema(sourceTreatmentSessionSchema);

/** A Treatment master a Source treatment matched, with its Session templates in order. */
export type MatchedTreatment = {
  id: number;
  code: string;
  name: string;
  sessionStructure: 'REPEATABLE' | 'SEQUENCED';
  templates: SessionTemplate[];
};

/** The Treatment Session template fields a plan session copies at assignment. */
export type SessionTemplate = {
  id: number;
  sessionNumber: number;
  label: string;
  procedure: string;
  durationMinutes: number | null;
  setupMinutes: number | null;
  cleaningMinutes: number | null;
  preparation: string | null;
  warning: string | null;
  equipment: string | null;
  roomType: string | null;
  therapistSkill: string | null;
};

/** What the EMR holds for a Source treatment, deleted or not. */
export type SyncedPlan = {
  id: number;
  patientId: number;
  isDeleted: boolean;
  sourceVersion: number | null;
  sourceHash: string | null;
};

/** The Patient Treatment Plan columns Treatment Sync owns. */
export type SyncedPlanValues = {
  patientId: number;
  treatmentId: number | null;
  treatmentName: string;
  treatmentCode: string;
  sessionStructure: 'REPEATABLE' | 'SEQUENCED';
  totalSessions: number;
  statusOverride: 'STOPPED' | null;
  // When the Source System assigned it; a new plan is dated to it.
  assignedAt: Date | null;
  // The Source Visit it was assigned in, and that Visit in the EMR when the EMR has it.
  sourceVisitId: number | null;
  assignedVisitId: number | null;
  // The templates new session rows copy; none when no Treatment master matched.
  templates: SessionTemplate[];
};

/** A Source record held back until what it belongs to arrives. */
export type ParkedTreatmentRecord = {
  recordType: 'treatment' | 'treatment-session';
  stamp: SourceStamp;
  waitsFor: 'patient' | 'treatment';
  waitsForSourceId: number;
  mrn: string | null;
  message: unknown;
};

type Outcome = 'created' | 'updated' | 'removed' | 'skipped' | 'parked';

export type TreatmentSyncPlan =
  | { action: 'skip'; tenantId: string; stamp: SourceStamp; planId?: number }
  | { action: 'record-removal'; tenantId: string; stamp: SourceStamp }
  | { action: 'park'; tenantId: string; parked: ParkedTreatmentRecord }
  | { action: 'create'; tenantId: string; stamp: SourceStamp; values: SyncedPlanValues }
  | {
      action: 'update';
      tenantId: string;
      stamp: SourceStamp;
      planId: number;
      values: SyncedPlanValues;
      // Parked in its place when only a booked session stops it from dropping sessions, so it
      // is tried again when its Patient next syncs.
      deferred: ParkedTreatmentRecord;
    }
  | { action: 'remove'; tenantId: string; stamp: SourceStamp; planId: number };

export type TreatmentSyncOutcome = {
  outcome: Outcome;
  sourceId: number;
  planId: number | null;
};

/** What the EMR holds for a Source treatment session: the plan session row it is synced to. */
export type SyncedSession = {
  id: number;
  patientTreatmentPlanId: number;
  sessionNumber: number;
  sourceVersion: number | null;
  sourceHash: string | null;
};

/** The plan session row a Source treatment session lands on. */
export type TargetSession = {
  id: number;
  sourceId: number | null;
  isReserved: boolean;
  completionStatus: 'PENDING' | 'COMPLETED';
  startedVisitId: number | null;
};

/**
 * How far along a session row is: completed, then started in a Visit, then pending. The Source
 * System can send two sessions with one number in a treatment; the one further along holds it.
 */
export function sessionProgress(row: {
  completionStatus: 'PENDING' | 'COMPLETED';
  startedVisitId: number | null;
}) {
  if (row.completionStatus === 'COMPLETED') return 2;

  return row.startedVisitId === null ? 0 : 1;
}

/** The Patient Treatment Plan Session columns Treatment Session Sync owns. */
export type SyncedSessionValues = {
  completionStatus: 'PENDING' | 'COMPLETED';
  // VISIT when a session the Source System has in progress lands in a Visit completed meanwhile.
  completionSource: 'SOURCE_SYNC' | 'VISIT' | null;
  completedVisitId: number | null;
  completedAt: Date | null;
  startedVisitId: number | null;
  startedAt: Date | null;
  // Left as the row holds it when the Source System sends none.
  durationMinutes: number | null;
  // The Source Visit the session names, linked once the EMR has it.
  sourceVisitId: number | null;
};

export type TreatmentSessionSyncPlan =
  | { action: 'skip'; tenantId: string; stamp: SourceStamp; sessionId?: number }
  | { action: 'record-removal'; tenantId: string; stamp: SourceStamp }
  | { action: 'park'; tenantId: string; parked: ParkedTreatmentRecord }
  | {
      action: 'write';
      tenantId: string;
      stamp: SourceStamp;
      targetId: number;
      // The row this Source session was synced to before, when it moved to another one.
      previousId: number | null;
      // The other Source session holding the row, which this one, further along, replaces.
      displaces: number | null;
      values: SyncedSessionValues;
    }
  | { action: 'release'; tenantId: string; stamp: SourceStamp; sessionId: number };

export type TreatmentSessionSyncOutcome = {
  outcome: Outcome;
  sourceId: number;
  sessionId: number | null;
};
