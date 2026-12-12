import { z } from 'zod';

import {
  flag,
  hasNoNul,
  optionalText,
  sourceRecordSchema,
  type SourceStamp,
} from '../../source-sync/schemas/source-sync-schema';

const SOURCE_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function isCalendarDate(value: string) {
  const match = SOURCE_DATE_PATTERN.exec(value);

  if (!match) {
    return false;
  }

  const [year, month, day] = match.slice(1).map(Number);

  // PostgreSQL has no year 0000 (1 BC follows 1 AD), so it would refuse the date.
  if (year === 0) {
    return false;
  }

  // setUTCFullYear, not Date.UTC: Date.UTC reads years 0-99 as 1900-1999.
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);

  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

function sourceDate(field: string) {
  return z
    .string({ error: `${field} must be a yyyy-MM-dd date.` })
    .refine(isCalendarDate, `${field} must be a yyyy-MM-dd date.`)
    .nullable()
    .optional()
    .transform((value) => value ?? null);
}

const sourceAddressSchema = z
  .object(
    {
      full: optionalText('address.full'),
      city: optionalText('address.city'),
      emirate: optionalText('address.emirate'),
      country: optionalText('address.country'),
    },
    { error: 'address must be an object.' }
  )
  .nullable()
  .optional()
  .transform((value) => value ?? { full: null, city: null, emirate: null, country: null });

// Only the Source Patient fields the EMR stores are validated. The Source System also sends
// facilityCode, emiratesIdType, isDeceased and deceasedDate; those are dropped so a value the
// EMR never reads cannot reject a Patient. Codes the EMR does not know are mapped leniently.
const sourcePatientSchema = z.object(
  {
    mrn: optionalText('mrn'),
    tempMrn: optionalText('tempMrn'),
    title: optionalText('title'),
    firstName: optionalText('firstName'),
    middleName: optionalText('middleName'),
    lastName: optionalText('lastName'),
    genderCode: optionalText('genderCode'),
    dateOfBirth: sourceDate('dateOfBirth'),
    maritalStatusCode: optionalText('maritalStatusCode'),
    mobile: optionalText('mobile'),
    email: optionalText('email'),
    address: sourceAddressSchema,
    nationality: optionalText('nationality'),
    religion: optionalText('religion'),
    emiratesId: optionalText('emiratesId'),
    passportNumber: optionalText('passportNumber'),
    uid: optionalText('uid'),
    isVip: flag('isVip'),
    isActive: flag('isActive'),
    languages: z
      .array(
        z
          .string({ error: 'languages must be a list of text.' })
          .refine(hasNoNul, 'languages must not contain a NUL character.'),
        {
          error: 'languages must be a list of text.',
        }
      )
      .nullable()
      .optional()
      .transform((value) => (value ?? []).map((language) => language.trim()).filter(Boolean)),
  },
  { error: 'data must be a Source Patient object.' }
);

export type SourcePatient = z.infer<typeof sourcePatientSchema>;

export const patientSyncMessageSchema = sourceRecordSchema(sourcePatientSchema);

/** What the EMR holds for a Source Patient, deleted or not. */
export type SyncedPatient = {
  id: number;
  mrn: string;
  isActive: boolean;
  isDeleted: boolean;
  sourceId: number | null;
  sourceHash: string | null;
  sourceVersion: number | null;
};

/** The Patient columns Patient Sync owns; every other column stays as the EMR left it. */
export type SyncedPatientValues = {
  mrn: string;
  uid: string | null;
  city: string | null;
  email: string | null;
  phone: string;
  title: string | null;
  isVip: boolean;
  gender: string;
  stateId: number | null;
  isActive: boolean;
  lastName: string;
  countryId: number | null;
  firstName: string;
  languageId: number | null;
  middleName: string | null;
  religionId: number | null;
  emiratesId: string | null;
  dateOfBirth: string | null;
  addressLine1: string | null;
  maritalStatus: string | null;
  nationalityId: number | null;
  passportNumber: string | null;
  registrationStatus: 'provisional' | 'registered';
};

export type PatientSyncPlan =
  | {
      action: 'skip';
      reason: 'stale';
      tenantId: string;
      stamp: SourceStamp;
      patientId?: number;
      mrn?: string;
    }
  | { action: 'record-removal'; tenantId: string; stamp: SourceStamp }
  | { action: 'create'; tenantId: string; stamp: SourceStamp; values: SyncedPatientValues }
  | {
      action: 'update';
      tenantId: string;
      stamp: SourceStamp;
      patientId: number;
      values: SyncedPatientValues;
    }
  | { action: 'remove'; tenantId: string; stamp: SourceStamp; patientId: number };

export type PatientSyncOutcome = {
  outcome: 'created' | 'updated' | 'removed' | 'skipped';
  sourceId: number;
  patientId: number | null;
  mrn: string | null;
};
