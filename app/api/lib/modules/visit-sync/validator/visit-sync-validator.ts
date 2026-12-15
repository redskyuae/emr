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
import { visitTypeRequiresDoctor } from '../../visit/visit-doctor-requirement';
import { visitSyncRepository } from '../repository/visit-sync-repository';
import {
  visitSyncMessageSchema,
  type SourceVisit,
  type SyncedVisit,
  type SyncedVisitValues,
  type VisitSyncPlan,
} from '../schemas/visit-sync-schema';
import {
  admitSourceKeys,
  localDateOf,
  resolveSyncedStatus,
  resolveTransitionTimes,
  tenantLocalToInstant,
  tenantToday,
} from './source-visit-mapping';

// The Visit Type a Source Visit takes when its visitType names none of the Tenant's.
const FALLBACK_VISIT_TYPE_CODE = 'OPD';
const CHIEF_COMPLAINT_MAX = 500;
const CANCELLATION_REASON_MAX = 255;

function clip(value: string | null, max: number) {
  return value === null ? null : value.slice(0, max);
}

function unprocessable(errors: string[]): ValidationResult<never> {
  return { success: false, errors, status: StatusCodes.UNPROCESSABLE_ENTITY };
}

async function resolveVisitType(tenantId: string, value: string | null) {
  const named = value
    ? await visitSyncRepository.findVisitTypeByCodeOrName(tenantId, value)
    : undefined;

  return (
    named ??
    (await visitSyncRepository.findVisitTypeByCodeOrName(tenantId, FALLBACK_VISIT_TYPE_CODE))
  );
}

// The Admit Source a Source Visit names, by its own name or code, then by the default code its
// HL7 name stands for. None when it names nothing the Tenant has.
async function resolveAdmitSourceId(tenantId: string, value: string | null) {
  for (const key of admitSourceKeys(value)) {
    const id = await visitSyncRepository.findAdmitSourceIdByCodeOrName(tenantId, key);

    if (id !== undefined) {
      return id;
    }
  }

  return undefined;
}

// The Patient a Source Visit belongs to: the one Patient Sync brought in under its source id,
// or else a Patient already in the EMR with its MRN.
async function resolvePatientId(tenantId: string, source: SourceVisit) {
  return (
    (await visitSyncRepository.findPatientIdBySourceId(tenantId, source.patientSourceId)) ??
    (source.mrn ? await visitSyncRepository.findPatientIdByMrn(tenantId, source.mrn) : undefined)
  );
}

async function resolveSyncedValues(
  sourceId: number,
  source: SourceVisit,
  patientId: number,
  existing: SyncedVisit | undefined,
  context: SourceSyncContext,
  now: Date
): Promise<ValidationResult<SyncedVisitValues>> {
  const { tenantId, timeZone } = context;
  const errors: string[] = [];

  if (source.visitDate === null) {
    return unprocessable([`Source Visit ${sourceId} has no visitDate.`]);
  }

  const [doctorId, visitType, admitSourceId] = await Promise.all([
    source.clinicianLicense
      ? visitSyncRepository.findDoctorIdByRegistrationNumber(tenantId, source.clinicianLicense)
      : Promise.resolve(undefined),
    resolveVisitType(tenantId, source.visitType),
    resolveAdmitSourceId(tenantId, source.admitSource),
  ]);

  if (!visitType) {
    errors.push(
      `No VisitType matches ${source.visitType ?? 'an empty visitType'} and the Tenant has no ${FALLBACK_VISIT_TYPE_CODE} VisitType.`
    );
  } else if (doctorId === undefined && visitTypeRequiresDoctor(visitType.code)) {
    // ADR 0049: an OPD Consultation needs a Doctor, so it is not stored without one.
    errors.push(
      source.clinicianLicense
        ? `No Doctor has registration number ${source.clinicianLicense}.`
        : `Source Visit ${sourceId} is an OPD Consultation with no clinicianLicense.`
    );
  }

  if (errors.length > 0 || !visitType) {
    return unprocessable(errors);
  }

  const visitDate = localDateOf(source.visitDate);
  const isPastVisit = visitDate < tenantToday(now, timeZone);
  const status = resolveSyncedStatus(source, existing?.status ?? null, isPastVisit);
  const checkedInAt = tenantLocalToInstant(source.visitDate, timeZone);

  return {
    success: true,
    data: {
      status,
      patientId,
      checkedInAt,
      doctorId: doctorId ?? null,
      visitTypeId: visitType.id,
      visitDate,
      admitSourceId: admitSourceId ?? null,
      legacyVisitNumber: source.visitNumber,
      chiefComplaint: clip(source.purposeOfVisit, CHIEF_COMPLAINT_MAX),
      cancellationReason:
        status === 'CANCELLED' ? clip(source.cancellationReason, CANCELLATION_REASON_MAX) : null,
      ...resolveTransitionTimes(status, source, existing ?? null, checkedInAt, timeZone, now),
    },
  };
}

/**
 * Turns one Visit Sync message into what to write. Stale and repeated messages become a
 * skip, so the Source System may redeliver any message safely. A Source Visit whose Patient
 * has not arrived yet is parked, to be applied when Patient Sync brings the Patient in.
 */
export async function validateVisitSync(
  payload: unknown,
  context: SourceSyncContext,
  now = new Date()
): Promise<ValidationResult<VisitSyncPlan>> {
  const parsed = visitSyncMessageSchema.safeParse(payload);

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
  const existing = await visitSyncRepository.findVisitBySourceId(tenantId, message.sourceId);

  if (existing && isStaleChange(existing, stamp)) {
    return {
      success: true,
      data: { action: 'skip', reason: 'stale', tenantId, stamp, visitId: existing.id },
    };
  }

  if (message.operation !== 'upsert') {
    // A merged Source Visit lives on as mergedIntoSourceId, whose own upsert carries it here.
    // One the EMR never stored (parked, or not arrived) still has its removal recorded, so an
    // older upsert delivered after it cannot create or park the Visit again.
    return existing
      ? { success: true, data: { action: 'remove', tenantId, stamp, visitId: existing.id } }
      : { success: true, data: { action: 'record-removal', tenantId, stamp } };
  }

  if (!existing) {
    const removal = await sourceSyncRepository.findRemoval(tenantId, 'visit', stamp.sourceId);

    if (removal && isBlockedByRemoval(removal, stamp)) {
      return { success: true, data: { action: 'skip', reason: 'stale', tenantId, stamp } };
    }
  }

  const patientId = await resolvePatientId(tenantId, message.data);

  if (patientId === undefined) {
    return {
      success: true,
      data: {
        action: 'park',
        tenantId,
        parked: {
          stamp,
          // The validated record, not the raw payload: it re-validates to itself on release,
          // and fields the EMR ignores cannot stop it being stored.
          message,
          mrn: message.data.mrn,
          patientSourceId: message.data.patientSourceId,
        },
      },
    };
  }

  const values = await resolveSyncedValues(
    message.sourceId,
    message.data,
    patientId,
    existing,
    context,
    now
  );

  if (!values.success) {
    return values;
  }

  if (!existing) {
    return { success: true, data: { action: 'create', tenantId, stamp, values: values.data } };
  }

  return {
    success: true,
    data: {
      action: 'update',
      stamp,
      tenantId,
      visitId: existing.id,
      values: values.data,
      expectedStatus: existing.status,
      reallocateQueueToken:
        existing.isDeleted ||
        existing.doctorId !== values.data.doctorId ||
        existing.visitDate !== values.data.visitDate,
    },
  };
}

const releaseInputSchema = sourceIdentifier('patientSourceId');

/** Checks the Patient whose parked Source Visits are about to be applied. */
export function validateReleaseParkedVisits(
  patientSourceId: unknown,
  mrn: string | null
): ValidationResult<{ patientSourceId: number; mrn: string | null }> {
  const parsed = releaseInputSchema.safeParse(patientSourceId);

  if (!parsed.success) {
    return {
      success: false,
      errors: formatValidationErrors(parsed.error),
      status: StatusCodes.BAD_REQUEST,
    };
  }

  return { success: true, data: { patientSourceId: parsed.data, mrn } };
}
