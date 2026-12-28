import { StatusCodes } from 'http-status-codes';

import { getDatabaseError } from '@/app/api/lib/utils/db-errors';
import type { ValidationResult } from '@/app/api/lib/utils/types';
import { staffRepository } from '../../staff/repository/staff-repository';
import { therapistRepository } from '../repository/therapist-repository';

const THERAPIST_EMAIL_EXISTS = 'A Staff member with this email already exists.';
const STAFF_CODE_EXISTS = "Staff code '{value}' already exists.";
const THERAPIST_REGISTRATION_EXISTS = 'Therapist registration number {value} already exists.';

type TherapistUniqueFields = {
  email?: string;
  staffCode?: string | null;
  registrationNumber?: string | null;
};

function duplicateError(template: string, value: string) {
  return template.replace('{value}', value);
}

export function therapistEmailExistsError() {
  return THERAPIST_EMAIL_EXISTS;
}

export async function validateTherapistUniqueness(
  tenantId: string,
  input: TherapistUniqueFields,
  { excludeId, excludeUserId }: { excludeId?: number; excludeUserId?: string } = {}
): Promise<ValidationResult<void>> {
  const { email, staffCode, registrationNumber } = input;
  const [existingUser, existingStaffCode, existingRegistration] = await Promise.all([
    email ? staffRepository.findUserByEmail(email) : undefined,
    staffCode
      ? staffRepository.findNonDeletedByStaffCode(tenantId, staffCode, { excludeUserId })
      : undefined,
    registrationNumber
      ? therapistRepository.findActiveByRegistrationNumber(tenantId, registrationNumber, {
          excludeId,
        })
      : undefined,
  ]);
  const errors: string[] = [];

  if (existingUser) errors.push(THERAPIST_EMAIL_EXISTS);
  if (existingStaffCode && staffCode) errors.push(duplicateError(STAFF_CODE_EXISTS, staffCode));
  if (existingRegistration && registrationNumber) {
    errors.push(duplicateError(THERAPIST_REGISTRATION_EXISTS, registrationNumber));
  }

  return errors.length > 0
    ? { success: false, errors, status: StatusCodes.CONFLICT }
    : { success: true, data: undefined };
}

export function getTherapistUniqueConstraintErrors(
  error: unknown,
  input: Pick<TherapistUniqueFields, 'staffCode' | 'registrationNumber'>
): string[] {
  const databaseError = getDatabaseError(error);

  if (databaseError?.code !== '23505') return [];

  if (
    databaseError.constraint === 'therapist_tenant_registration_number_idx' &&
    input.registrationNumber
  ) {
    return [duplicateError(THERAPIST_REGISTRATION_EXISTS, input.registrationNumber)];
  }

  if (databaseError.constraint === 'staff_profile_tenant_staff_code_idx' && input.staffCode) {
    return [duplicateError(STAFF_CODE_EXISTS, input.staffCode)];
  }

  if (
    databaseError.constraint === 'user_email_unique' ||
    databaseError.constraint === 'staff_profile_user_tenant_idx' ||
    databaseError.constraint === 'staff_profile_user_not_deleted_idx' ||
    databaseError.constraint === 'therapist_user_not_deleted_idx'
  ) {
    return [THERAPIST_EMAIL_EXISTS];
  }

  return [];
}
