import { StatusCodes } from 'http-status-codes';

import type { ValidationResult } from '@/app/api/lib/utils/types';
import { formatValidationErrors } from '@/app/api/lib/utils/utils';
import { visitTypeRequiresDoctor } from '../../visit/visit-doctor-requirement';
import { visitSyncRepository } from '../repository/visit-sync-repository';
import {
  visitSyncMessageSchema,
  type SourceStamp,
  type SourceVisit,
  type SyncedVisit,
  type SyncedVisitValues,
  type VisitSyncContext,
  type VisitSyncPlan,
} from '../schemas/visit-sync-schema';
import {
  localDateOf,
  resolveSyncedStatus,
  resolveTransitionTimes,
  tenantLocalToInstant,
} from './source-visit-mapping';

// The Visit Type a Source Visit takes when its visitType names none of the Tenant's.
const FALLBACK_VISIT_TYPE_CODE = 'OPD';
const CHIEF_COMPLAINT_MAX = 500;
const CANCELLATION_REASON_MAX = 255;

function clip(value: string | null, max: number) {
  return value === null ? null : value.slice(0, max);
}

function isStale(existing: SyncedVisit, stamp: SourceStamp) {
  if (existing.sourceVersion === null) {
    return false;
  }

  return (
    stamp.sourceVersion < existing.sourceVersion ||
    (stamp.sourceVersion === existing.sourceVersion && stamp.sourceHash === existing.sourceHash)
  );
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

async function resolveSyncedValues(
  sourceId: number,
  source: SourceVisit,
  existing: SyncedVisit | undefined,
  context: VisitSyncContext,
  now: Date
): Promise<ValidationResult<SyncedVisitValues>> {
  const { tenantId, timeZone } = context;
  const errors: string[] = [];

  if (source.visitDate === null) {
    errors.push(`Source Visit ${sourceId} has no visitDate.`);
  }

  if (source.mrn === null) {
    errors.push(`Source Visit ${sourceId} has no MRN to match a Patient.`);
  }

  if (errors.length > 0 || source.visitDate === null || source.mrn === null) {
    return unprocessable(errors);
  }

  const [patientId, doctorId, visitType, admitSourceId] = await Promise.all([
    visitSyncRepository.findPatientIdByMrn(tenantId, source.mrn),
    source.clinicianLicense
      ? visitSyncRepository.findDoctorIdByRegistrationNumber(tenantId, source.clinicianLicense)
      : Promise.resolve(undefined),
    resolveVisitType(tenantId, source.visitType),
    source.admitSource
      ? visitSyncRepository.findAdmitSourceIdByCodeOrName(tenantId, source.admitSource)
      : Promise.resolve(undefined),
  ]);

  if (patientId === undefined) {
    errors.push(`No Patient matches source Patient ${source.patientSourceId}.`);
  }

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

  if (errors.length > 0 || patientId === undefined || !visitType) {
    return unprocessable(errors);
  }

  const status = resolveSyncedStatus(source, existing?.status ?? null);
  const checkedInAt = tenantLocalToInstant(source.visitDate, timeZone);

  return {
    success: true,
    data: {
      status,
      patientId,
      checkedInAt,
      doctorId: doctorId ?? null,
      visitTypeId: visitType.id,
      visitDate: localDateOf(source.visitDate),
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
 * skip, so the Source System may redeliver any message safely.
 */
export async function validateVisitSync(
  payload: unknown,
  context: VisitSyncContext,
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

  if (existing && isStale(existing, stamp)) {
    return {
      success: true,
      data: { action: 'skip', reason: 'stale', sourceId: message.sourceId, visitId: existing.id },
    };
  }

  if (message.operation !== 'upsert') {
    // A merged Source Visit lives on as mergedIntoSourceId, whose own upsert carries it here.
    return existing
      ? { success: true, data: { action: 'remove', tenantId, stamp, visitId: existing.id } }
      : {
          success: true,
          data: { action: 'skip', reason: 'not-found', sourceId: message.sourceId },
        };
  }

  const values = await resolveSyncedValues(message.sourceId, message.data, existing, context, now);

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
      reallocateQueueToken:
        existing.isDeleted ||
        existing.doctorId !== values.data.doctorId ||
        existing.visitDate !== values.data.visitDate,
    },
  };
}
