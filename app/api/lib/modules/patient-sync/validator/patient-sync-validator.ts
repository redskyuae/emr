import { StatusCodes } from 'http-status-codes';

import type { ValidationResult } from '@/app/api/lib/utils/types';
import { formatValidationErrors } from '@/app/api/lib/utils/utils';
import { sourceSyncRepository } from '../../source-sync/repository/source-sync-repository';
import {
  isBlockedByRemoval,
  isStaleChange,
  type SourceStamp,
  type SourceSyncContext,
} from '../../source-sync/schemas/source-sync-schema';
import { patientSyncRepository } from '../repository/patient-sync-repository';
import {
  patientSyncMessageSchema,
  type PatientSyncPlan,
  type SourcePatient,
  type SyncedPatient,
  type SyncedPatientValues,
} from '../schemas/patient-sync-schema';
import {
  clip,
  mapEmail,
  mapEmiratesId,
  mapGender,
  mapMaritalStatus,
  mapPhone,
  mapTitle,
  referenceKeys,
} from './source-patient-mapping';

// The Patient's last name when the Source System has none; the column requires one.
const MISSING_LAST_NAME = '-';
// The length of the Patient MRN column.
const MRN_MAX = 20;

function unprocessable(errors: string[]): ValidationResult<never> {
  return { success: false, errors, status: StatusCodes.UNPROCESSABLE_ENTITY };
}

async function resolveLanguageId(languages: string[]) {
  for (const language of languages) {
    const id = await patientSyncRepository.findLanguageId(referenceKeys('language', language));

    if (id !== undefined) {
      return id;
    }
  }

  return undefined;
}

async function resolveAddress(address: SourcePatient['address']) {
  const countryId = await patientSyncRepository.findCountryId(
    referenceKeys('country', address.country)
  );
  const state = address.emirate
    ? await patientSyncRepository.findStateId(address.emirate, countryId ?? null)
    : undefined;

  return { stateId: state?.id ?? null, countryId: countryId ?? state?.countryId ?? null };
}

async function resolveSyncedValues(
  sourceId: number,
  mrn: string,
  source: SourcePatient
): Promise<ValidationResult<SyncedPatientValues>> {
  const errors: string[] = [];
  const phone = mapPhone(source.mobile);

  if (source.firstName === null) {
    errors.push(`Source Patient ${sourceId} has no firstName.`);
  }

  if (phone === null) {
    errors.push(`Source Patient ${sourceId} has no mobile.`);
  }

  if (errors.length > 0 || source.firstName === null || phone === null) {
    return unprocessable(errors);
  }

  const [nationalityId, religionId, languageId, address] = await Promise.all([
    patientSyncRepository.findNationalityId(referenceKeys('nationality', source.nationality)),
    patientSyncRepository.findReligionId(referenceKeys('religion', source.religion)),
    resolveLanguageId(source.languages),
    resolveAddress(source.address),
  ]);

  return {
    success: true,
    data: {
      mrn,
      phone,
      ...address,
      isVip: source.isVip,
      isActive: source.isActive,
      title: mapTitle(source.title),
      gender: mapGender(source.genderCode),
      email: mapEmail(source.email),
      uid: clip(source.uid, 30),
      city: clip(source.address.city, 100),
      firstName: clip(source.firstName, 100) ?? '',
      lastName: clip(source.lastName, 100) ?? MISSING_LAST_NAME,
      middleName: clip(source.middleName, 100),
      dateOfBirth: source.dateOfBirth,
      emiratesId: mapEmiratesId(source.emiratesId),
      languageId: languageId ?? null,
      religionId: religionId ?? null,
      addressLine1: clip(source.address.full, 255),
      maritalStatus: mapMaritalStatus(source.maritalStatusCode),
      nationalityId: nationalityId ?? null,
      passportNumber: clip(source.passportNumber, 50),
      // A Patient known only by a temporary MRN has not finished registering at the source.
      registrationStatus: source.mrn === null ? 'provisional' : 'registered',
    },
  };
}

/**
 * Finds the Patient a new Source Patient should become: none, so it is created, or a Patient
 * registered in the EMR under the same MRN, which it takes over. An MRN that already belongs
 * to a different Source Patient is refused rather than merged.
 */
async function resolveTarget(
  tenantId: string,
  sourceId: number,
  mrn: string,
  existing: SyncedPatient | undefined
): Promise<ValidationResult<SyncedPatient | undefined>> {
  if (existing && existing.mrn.toLowerCase() === mrn.toLowerCase()) {
    return { success: true, data: existing };
  }

  const holder = await patientSyncRepository.findPatientByMrn(tenantId, mrn);

  if (!holder || holder.id === existing?.id) {
    return { success: true, data: existing };
  }

  if (existing || (holder.sourceId !== null && holder.sourceId !== sourceId)) {
    // The MRN itself stays out of the message: failures are logged.
    return unprocessable([
      `Source Patient ${sourceId} has an MRN that belongs to another Patient.`,
    ]);
  }

  return { success: true, data: holder };
}

/**
 * Turns one Patient Sync message into what to write. Stale and repeated messages become a
 * skip, so the Source System may redeliver any message safely.
 */
export async function validatePatientSync(
  payload: unknown,
  context: SourceSyncContext
): Promise<ValidationResult<PatientSyncPlan>> {
  const parsed = patientSyncMessageSchema.safeParse(payload);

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
  const existing = await patientSyncRepository.findPatientBySourceId(tenantId, message.sourceId);

  if (existing && isStaleChange(existing, stamp)) {
    // The MRN lets a redelivery finish releasing the Visits parked under it.
    const mrn = existing.isDeleted ? undefined : existing.mrn;
    return {
      success: true,
      data: { action: 'skip', reason: 'stale', tenantId, stamp, patientId: existing.id, mrn },
    };
  }

  if (message.operation !== 'upsert') {
    // A merged Source Patient lives on as mergedIntoSourceId, whose own upsert carries it here.
    // One the EMR never stored still has its removal recorded, so an older upsert delivered
    // after it cannot create the Patient.
    return existing
      ? { success: true, data: { action: 'remove', tenantId, stamp, patientId: existing.id } }
      : { success: true, data: { action: 'record-removal', tenantId, stamp } };
  }

  if (!existing) {
    const removal = await sourceSyncRepository.findRemoval(tenantId, 'patient', stamp.sourceId);

    if (removal && isBlockedByRemoval(removal, stamp)) {
      return { success: true, data: { action: 'skip', reason: 'stale', tenantId, stamp } };
    }
  }

  const mrn = message.data.mrn ?? message.data.tempMrn;

  if (mrn === null) {
    return unprocessable([`Source Patient ${message.sourceId} has no mrn or tempMrn.`]);
  }

  // Shortening the MRN could match, and take over, a different Patient's MRN.
  if (mrn.length > MRN_MAX) {
    return unprocessable([
      `Source Patient ${message.sourceId} has an MRN longer than ${MRN_MAX} characters.`,
    ]);
  }

  const target = await resolveTarget(tenantId, message.sourceId, mrn, existing);

  if (!target.success) {
    return target;
  }

  const values = await resolveSyncedValues(message.sourceId, mrn, message.data);

  if (!values.success) {
    return values;
  }

  return target.data
    ? {
        success: true,
        data: { action: 'update', tenantId, stamp, patientId: target.data.id, values: values.data },
      }
    : { success: true, data: { action: 'create', tenantId, stamp, values: values.data } };
}
