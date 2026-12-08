import { z } from 'zod';

import {
  flag,
  optionalText,
  sourceIdentifier,
  sourceRecordSchema,
  type SourceStamp,
} from '../../source-sync/schemas/source-sync-schema';
import type { VisitStatus } from '../../visit/schemas/visit-schema';

// The Source System sends local Tenant wall-clock times with no offset, e.g. 2026-12-08T09:30:00.
// A fractional-seconds suffix is tolerated because .NET serializers emit one when it is non-zero.
const SOURCE_DATE_TIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,7})?$/;

function isCalendarDateTime(value: string) {
  const match = SOURCE_DATE_TIME_PATTERN.exec(value);

  if (!match) {
    return false;
  }

  const [year, month, day, hour, minute, second] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day &&
    date.getUTCHours() === hour &&
    date.getUTCMinutes() === minute &&
    date.getUTCSeconds() === second
  );
}

function sourceDateTime(field: string) {
  return z
    .string({ error: `${field} must be a yyyy-MM-ddTHH:mm:ss date and time.` })
    .refine(isCalendarDateTime, `${field} must be a yyyy-MM-ddTHH:mm:ss date and time.`)
    .nullable()
    .optional()
    .transform((value) => value ?? null);
}

// Only the Source Visit fields the EMR stores are validated. The Source System also sends
// visitMode, visitClassification, clinicianName, department, patientClass, tokenNumber,
// facilityCode, appointmentSourceId, doctorAppointmentSourceId, parentVisitSourceId and
// isTemporary; those are dropped so a value the EMR never reads cannot reject a Visit.
const sourceVisitSchema = z.object(
  {
    patientSourceId: sourceIdentifier('patientSourceId'),
    // A parked Visit keeps its MRN, whole, to match its Patient (varchar(20), like the Patient's).
    mrn: optionalText('mrn').refine(
      (value) => value === null || value.length <= 20,
      'mrn must be at most 20 characters.'
    ),
    visitNumber: optionalText('visitNumber'),
    visitDate: sourceDateTime('visitDate'),
    visitEndDate: sourceDateTime('visitEndDate'),
    visitType: optionalText('visitType'),
    clinicianLicense: optionalText('clinicianLicense'),
    purposeOfVisit: optionalText('purposeOfVisit'),
    admitSource: optionalText('admitSource'),
    isCancelled: flag('isCancelled'),
    cancellationReason: optionalText('cancellationReason'),
    isDoctorAssessmentDone: flag('isDoctorAssessmentDone'),
    doctorAssessmentCompletedAt: sourceDateTime('doctorAssessmentCompletedAt'),
    isEnded: flag('isEnded'),
    isDischarged: flag('isDischarged'),
    dischargeDate: sourceDateTime('dischargeDate'),
  },
  { error: 'data must be a Source Visit object.' }
);

export type SourceVisit = z.infer<typeof sourceVisitSchema>;

export const visitSyncMessageSchema = sourceRecordSchema(sourceVisitSchema);

export type VisitSyncMessage = z.infer<typeof visitSyncMessageSchema>;

/** What the EMR holds for a Source Visit, deleted or not. */
export type SyncedVisit = {
  id: number;
  status: VisitStatus;
  doctorId: number | null;
  visitDate: string;
  isDeleted: boolean;
  sourceVersion: number | null;
  sourceHash: string | null;
  checkedInAt: Date;
  consultationStartedAt: Date | null;
  completedAt: Date | null;
  cancelledAt: Date | null;
};

/** The Visit columns Visit Sync owns; Visit Number and Queue Token are allocated on write. */
export type SyncedVisitValues = {
  status: VisitStatus;
  doctorId: number | null;
  patientId: number;
  visitDate: string;
  completedAt: Date | null;
  cancelledAt: Date | null;
  visitTypeId: number;
  checkedInAt: Date;
  admitSourceId: number | null;
  chiefComplaint: string | null;
  legacyVisitNumber: string | null;
  cancellationReason: string | null;
  consultationStartedAt: Date | null;
};

/** A Source Visit whose Patient has not arrived yet, held until Patient Sync brings it in. */
export type ParkedVisit = {
  stamp: SourceStamp;
  mrn: string | null;
  message: unknown;
  patientSourceId: number;
};

export type VisitSyncPlan =
  | {
      action: 'skip';
      reason: 'stale';
      tenantId: string;
      stamp: SourceStamp;
      visitId?: number;
    }
  | { action: 'record-removal'; tenantId: string; stamp: SourceStamp }
  | { action: 'park'; tenantId: string; parked: ParkedVisit }
  | { action: 'create'; tenantId: string; stamp: SourceStamp; values: SyncedVisitValues }
  | {
      action: 'update';
      tenantId: string;
      stamp: SourceStamp;
      visitId: number;
      values: SyncedVisitValues;
      // The Visit Status the values were worked out from; a different one at write time
      // means the EMR moved the Visit on in between, so the message is validated again.
      expectedStatus: VisitStatus;
      reallocateQueueToken: boolean;
    }
  | { action: 'remove'; tenantId: string; stamp: SourceStamp; visitId: number };

export type VisitSyncOutcome = {
  outcome: 'created' | 'updated' | 'removed' | 'skipped' | 'parked';
  sourceId: number;
  visitId: number | null;
};
