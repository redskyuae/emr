import { StatusCodes } from 'http-status-codes';

import type { ValidationResult } from '@/app/api/lib/utils/types';
import { formatValidationErrors } from '@/app/api/lib/utils/utils';
import { sourceSyncRepository } from '../../source-sync/repository/source-sync-repository';
import {
  isBlockedByRemoval,
  isStaleChange,
  sourceIdentifier,
  type SourceStamp,
  type SourceSyncContext,
} from '../../source-sync/schemas/source-sync-schema';
import { MAX_VISIT_DIAGNOSES } from '../../visit-diagnosis/schemas/visit-diagnosis-schema';
import { tenantLocalToInstant } from '../../visit-sync/validator/source-visit-mapping';
import { consultationSyncRepository } from '../repository/consultation-sync-repository';
import {
  consultationSyncMessageSchema,
  type ConsultationSyncPlan,
  type ConsultationVisit,
  type SourceConsultation,
  type SyncedConsultationValues,
  type SyncedDiagnosisValues,
  type SyncedNoteValues,
} from '../schemas/consultation-sync-schema';
import {
  consultationNoteSections,
  progressNoteTexts,
  type NotedDiagnoses,
  type NotedDiagnosis,
} from './consultation-note-mapping';
import { consultationVitalSigns } from './consultation-vitals-mapping';

// The Clinical Note Types a Source Consultation writes: its Consultation note, and a Progress
// Note per procedure note. Both are seeded for every Tenant at provisioning.
const CONSULTATION_NOTE_TYPE = 'CONS';
const PROGRESS_NOTE_TYPE = 'PROG';
const DIAGNOSIS_NOTES_MAX = 500;

function clip(value: string | null, max: number) {
  return value === null ? null : value.slice(0, max);
}

function unprocessable(errors: string[]): ValidationResult<never> {
  return { success: false, errors, status: StatusCodes.UNPROCESSABLE_ENTITY };
}

// The Visit belongs to the consultation's Patient when Patient Sync linked that Patient under
// the same source id or, for a Patient it never linked, when the MRN matches.
function belongsToVisitPatient(source: SourceConsultation, visit: ConsultationVisit) {
  if (visit.patientSourceId !== null) {
    return visit.patientSourceId === source.patientSourceId;
  }

  return source.mrn !== null && source.mrn.toLowerCase() === visit.patientMrn.toLowerCase();
}

type ResolvedDiagnoses = {
  diagnoses: SyncedDiagnosisValues[];
  noted: Required<NotedDiagnoses>;
};

type CodedDiagnosis = NotedDiagnosis & {
  id: number;
  isPrimary: boolean;
  codeSystem: SyncedDiagnosisValues['codeSystem'];
};

function codeKey(codeSystem: SyncedDiagnosisValues['codeSystem'], id: number | null) {
  return `${codeSystem}:${id}`;
}

/**
 * The Visit Diagnoses a Source Consultation records, by code against the Tenant's ICD-10-CM
 * codes first, then its Ayurveda codes. Entries naming one code (J45.909 and j45.909) are one
 * diagnosis, Primary if any of them is. A code the Visit already has from the EMR or another
 * consultation is not recorded twice, and the Visit keeps to the Visit editor's limit of
 * diagnoses: the Visit editor saves the whole list, and refuses a repeated code or one too many.
 * The first primary diagnosis in each code system is the Principal one, unless the Visit already
 * has a Principal there that this consultation does not own; the rest are Secondary. A code in
 * neither master, a diagnosis past the limit, and the narrative of one whose code the Visit
 * already has are returned to be written in the Assessment.
 */
async function resolveDiagnoses(
  tenantId: string,
  visitId: number,
  sourceId: number,
  source: SourceConsultation
): Promise<ResolvedDiagnoses> {
  const codes = [
    ...new Set(source.diagnoses.flatMap((diagnosis) => (diagnosis.code ? [diagnosis.code] : []))),
  ];
  const [icdIds, ayurvedaIds, others] = await Promise.all([
    consultationSyncRepository.findDiagnosisCodeIds(tenantId, codes),
    consultationSyncRepository.findAyurvedaDiagnosisCodeIds(tenantId, codes),
    source.diagnoses.length > 0
      ? consultationSyncRepository.findOtherVisitDiagnoses(tenantId, visitId, sourceId)
      : Promise.resolve([]),
  ]);
  const principalTaken = new Set(
    others.flatMap((other) => (other.diagnosisType === 'PRINCIPAL' ? [other.codeSystem] : []))
  );
  const onVisit = new Set(
    others.map((other) =>
      other.codeSystem === 'ICD10CM'
        ? codeKey('ICD10CM', other.diagnosisCodeId)
        : codeKey('AYURVEDA', other.ayurvedaDiagnosisCodeId)
    )
  );
  const coded = new Map<string, CodedDiagnosis>();
  const onVisitNoted = new Map<string, NotedDiagnosis>();
  const unmatched: NotedDiagnosis[] = [];

  for (const diagnosis of source.diagnoses) {
    const lookup = diagnosis.code?.toLowerCase();
    const icdId = lookup === undefined ? undefined : icdIds.get(lookup);
    const ayurvedaId = lookup === undefined ? undefined : ayurvedaIds.get(lookup);
    const noted = {
      code: diagnosis.code,
      narrative: diagnosis.narrative,
      description: diagnosis.description,
    };
    const id = icdId ?? ayurvedaId;

    if (id === undefined) {
      if (diagnosis.code || diagnosis.description || diagnosis.narrative) {
        unmatched.push(noted);
      }
      continue;
    }

    const codeSystem = icdId !== undefined ? 'ICD10CM' : 'AYURVEDA';
    const key = codeKey(codeSystem, id);
    const same = coded.get(key);

    if (onVisit.has(key)) {
      // The Visit's own row is left as it is; a narrative this one brings is kept in the note.
      const narrativeKey = `${key}:${diagnosis.narrative}`;

      if (diagnosis.narrative && !onVisitNoted.has(narrativeKey)) {
        onVisitNoted.set(narrativeKey, noted);
      }
      continue;
    }

    if (same) {
      same.isPrimary ||= diagnosis.isPrimary === true;
      same.narrative ??= diagnosis.narrative;
      continue;
    }

    coded.set(key, { ...noted, id, codeSystem, isPrimary: diagnosis.isPrimary === true });
  }

  const room = Math.max(0, MAX_VISIT_DIAGNOSES - others.length);
  const recorded = [...coded.values()].slice(0, room);
  const overLimit = [...coded.values()].slice(room).map(({ code, narrative, description }) => ({
    code,
    narrative,
    description,
  }));
  const diagnoses = recorded.map((diagnosis, index): SyncedDiagnosisValues => {
    const principal = diagnosis.isPrimary && !principalTaken.has(diagnosis.codeSystem);

    if (principal) {
      principalTaken.add(diagnosis.codeSystem);
    }

    return {
      sortOrder: index + 1,
      codeSystem: diagnosis.codeSystem,
      notes: clip(diagnosis.narrative, DIAGNOSIS_NOTES_MAX),
      diagnosisType: principal ? 'PRINCIPAL' : 'SECONDARY',
      diagnosisCodeId: diagnosis.codeSystem === 'ICD10CM' ? diagnosis.id : null,
      ayurvedaDiagnosisCodeId: diagnosis.codeSystem === 'AYURVEDA' ? diagnosis.id : null,
    };
  });

  return { diagnoses, noted: { unmatched, overLimit, onVisit: [...onVisitNoted.values()] } };
}

// A signed consultation is signed when the Source System ended or assessed it; one that says it
// is signed but gives no time is taken as signed now.
function signing(
  source: SourceConsultation,
  timeZone: string,
  now: Date
): Pick<SyncedNoteValues, 'status' | 'signedAt'> {
  if (!source.endVisit?.hasSignature) {
    return { status: 'draft', signedAt: null };
  }

  const at = source.visitEndedAt ?? source.assessmentCompletedAt ?? source.endedAt;

  return { status: 'signed', signedAt: at ? tenantLocalToInstant(at, timeZone) : now };
}

async function resolveSyncedValues(
  sourceId: number,
  source: SourceConsultation,
  visit: ConsultationVisit,
  context: SourceSyncContext,
  now: Date
): Promise<ValidationResult<SyncedConsultationValues>> {
  const { tenantId, timeZone } = context;
  const errors: string[] = [];

  if (!belongsToVisitPatient(source, visit)) {
    errors.push(
      `Source Consultation ${sourceId} names Patient ${source.patientSourceId}, but Source Visit ${source.visitSourceId} belongs to another Patient.`
    );
  }

  if (visit.doctorUserId === null) {
    // ADR 0056: synced notes are authored by the Visit's Doctor, so the Visit needs one.
    errors.push(
      `Source Consultation ${sourceId} cannot be stored: the Visit for Source Visit ${source.visitSourceId} has no Doctor.`
    );
  }

  const noteTypes = await consultationSyncRepository.findNoteTypeIdsByCode(tenantId, [
    CONSULTATION_NOTE_TYPE,
    PROGRESS_NOTE_TYPE,
  ]);
  const consultationTypeId = noteTypes.get(CONSULTATION_NOTE_TYPE);
  const progressTypeId = noteTypes.get(PROGRESS_NOTE_TYPE);

  for (const [code, id] of [
    [CONSULTATION_NOTE_TYPE, consultationTypeId],
    [PROGRESS_NOTE_TYPE, progressTypeId],
  ] as const) {
    if (id === undefined) {
      errors.push(`The Tenant has no ${code} Clinical Note Type.`);
    }
  }

  if (
    errors.length > 0 ||
    visit.doctorUserId === null ||
    consultationTypeId === undefined ||
    progressTypeId === undefined
  ) {
    return unprocessable(errors);
  }

  const { diagnoses, noted } = await resolveDiagnoses(tenantId, visit.id, sourceId, source);
  const signed = signing(source, timeZone, now);

  return {
    success: true,
    data: {
      diagnoses,
      visitId: visit.id,
      patientId: visit.patientId,
      vitalSigns: consultationVitalSigns(source, timeZone, visit.checkedInAt),
      authorUserId: visit.doctorUserId,
      progressNotes: progressNoteTexts(source).map((text) => ({
        ...signed,
        plan: null,
        objective: null,
        subjective: text,
        assessment: null,
        noteTypeId: progressTypeId,
      })),
      consultationNote: {
        ...signed,
        ...consultationNoteSections(source, noted),
        noteTypeId: consultationTypeId,
      },
    },
  };
}

/**
 * Turns one Consultation Sync message into what to write. Stale and repeated messages become a
 * skip, so the Source System may redeliver any message safely. A Source Consultation whose Visit
 * has not arrived yet is parked, to be applied when Visit Sync brings the Visit in.
 */
export async function validateConsultationSync(
  payload: unknown,
  context: SourceSyncContext,
  now = new Date()
): Promise<ValidationResult<ConsultationSyncPlan>> {
  const parsed = consultationSyncMessageSchema.safeParse(payload);

  if (!parsed.success) {
    return {
      success: false,
      errors: formatValidationErrors(parsed.error),
      status: StatusCodes.BAD_REQUEST,
    };
  }

  const message = parsed.data;
  const { tenantId } = context;
  const stamp: SourceStamp = {
    sourceId: message.sourceId,
    sourceHash: message.hash,
    sourceVersion: message.sourceVersion,
  };
  const existing = await consultationSyncRepository.findConsultationNoteBySourceId(
    tenantId,
    message.sourceId
  );

  if (existing && isStaleChange(existing, stamp)) {
    return {
      success: true,
      data: { action: 'skip', reason: 'stale', tenantId, stamp, noteId: existing.id },
    };
  }

  if (message.operation !== 'upsert') {
    // A merged consultation lives on as mergedIntoSourceId, whose own upsert carries it here.
    // One the EMR never stored still has its removal recorded, so an older upsert delivered
    // after it cannot create or park the consultation again.
    return existing
      ? { success: true, data: { action: 'remove', tenantId, stamp, noteId: existing.id } }
      : { success: true, data: { action: 'record-removal', tenantId, stamp } };
  }

  if (!existing) {
    const removal = await sourceSyncRepository.findRemoval(
      tenantId,
      'consultation',
      stamp.sourceId
    );

    if (removal && isBlockedByRemoval(removal, stamp)) {
      return { success: true, data: { action: 'skip', reason: 'stale', tenantId, stamp } };
    }
  }

  const visit = await consultationSyncRepository.findVisitBySourceId(
    tenantId,
    message.data.visitSourceId
  );

  if (!visit) {
    return {
      success: true,
      data: {
        action: 'park',
        tenantId,
        parked: {
          stamp,
          // The validated record, not the raw payload: it re-validates to itself on release.
          message,
          visitSourceId: message.data.visitSourceId,
        },
      },
    };
  }

  const values = await resolveSyncedValues(message.sourceId, message.data, visit, context, now);

  if (!values.success) {
    return values;
  }

  return { success: true, data: { action: 'write', tenantId, stamp, values: values.data } };
}

const releaseInputSchema = sourceIdentifier('visitSourceId');

/** Checks the Source Visit whose parked consultations are about to be applied. */
export function validateReleaseParkedConsultations(
  visitSourceId: unknown
): ValidationResult<{ visitSourceId: number }> {
  const parsed = releaseInputSchema.safeParse(visitSourceId);

  if (!parsed.success) {
    return {
      success: false,
      errors: formatValidationErrors(parsed.error),
      status: StatusCodes.BAD_REQUEST,
    };
  }

  return { success: true, data: { visitSourceId: parsed.data } };
}

const patientIdSchema = sourceIdentifier('patientId');

/** Checks the EMR Patient whose Visits' parked consultations are about to be applied. */
export function validateReleasePatientParkedConsultations(
  patientId: unknown
): ValidationResult<{ patientId: number }> {
  const parsed = patientIdSchema.safeParse(patientId);

  if (!parsed.success) {
    return {
      success: false,
      errors: formatValidationErrors(parsed.error),
      status: StatusCodes.BAD_REQUEST,
    };
  }

  return { success: true, data: { patientId: parsed.data } };
}
