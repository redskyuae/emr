import { StatusCodes } from 'http-status-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { staffRepository } from '../../staff/repository/staff-repository';
import { therapistRepository } from '../repository/therapist-repository';
import {
  getTherapistUniqueConstraintErrors,
  validateTherapistUniqueness,
} from './therapist-uniqueness-validator';

vi.mock('../../staff/repository/staff-repository', () => ({
  staffRepository: { findUserByEmail: vi.fn(), findNonDeletedByStaffCode: vi.fn() },
}));
vi.mock('../repository/therapist-repository', () => ({
  therapistRepository: { findActiveByRegistrationNumber: vi.fn() },
}));

const staffRepo = vi.mocked(staffRepository);
const therapistRepo = vi.mocked(therapistRepository);

describe('Therapist uniqueness validation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    staffRepo.findUserByEmail.mockResolvedValue(undefined as never);
    staffRepo.findNonDeletedByStaffCode.mockResolvedValue(undefined);
    therapistRepo.findActiveByRegistrationNumber.mockResolvedValue(undefined);
  });

  it('should skip repository lookups for empty unique fields', async () => {
    await expect(
      validateTherapistUniqueness('tenant-1', { staffCode: null, registrationNumber: '' })
    ).resolves.toEqual({ success: true, data: undefined });
    expect(staffRepo.findUserByEmail).not.toHaveBeenCalled();
    expect(staffRepo.findNonDeletedByStaffCode).not.toHaveBeenCalled();
    expect(therapistRepo.findActiveByRegistrationNumber).not.toHaveBeenCalled();
  });

  it('should return every duplicate as a conflict with exact messages', async () => {
    staffRepo.findUserByEmail.mockResolvedValue({ id: 'user-2' } as never);
    staffRepo.findNonDeletedByStaffCode.mockResolvedValue({ id: 'staff-2' } as never);
    therapistRepo.findActiveByRegistrationNumber.mockResolvedValue({ id: 3 } as never);

    await expect(
      validateTherapistUniqueness('tenant-1', {
        email: 'meera@example.com',
        staffCode: 'THR-1',
        registrationNumber: 'REG-1',
      })
    ).resolves.toEqual({
      success: false,
      status: StatusCodes.CONFLICT,
      errors: [
        'A Staff member with this email already exists.',
        "Staff code 'THR-1' already exists.",
        'Therapist registration number REG-1 already exists.',
      ],
    });
  });

  it('should pass exclusions to the staff code and registration lookups', async () => {
    await validateTherapistUniqueness(
      'tenant-1',
      { staffCode: 'THR-1', registrationNumber: 'REG-1' },
      { excludeId: 4, excludeUserId: 'user-4' }
    );

    expect(staffRepo.findNonDeletedByStaffCode).toHaveBeenCalledWith('tenant-1', 'THR-1', {
      excludeUserId: 'user-4',
    });
    expect(therapistRepo.findActiveByRegistrationNumber).toHaveBeenCalledWith('tenant-1', 'REG-1', {
      excludeId: 4,
    });
  });

  it('should map the registration unique constraint', () => {
    expect(
      getTherapistUniqueConstraintErrors(
        { code: '23505', constraint: 'therapist_tenant_registration_number_idx' },
        { registrationNumber: 'REG-1' }
      )
    ).toEqual(['Therapist registration number REG-1 already exists.']);
  });

  it('should map a wrapped staff code unique constraint', () => {
    expect(
      getTherapistUniqueConstraintErrors(
        { cause: { code: '23505', constraint: 'staff_profile_tenant_staff_code_idx' } },
        { staffCode: 'THR-1' }
      )
    ).toEqual(["Staff code 'THR-1' already exists."]);
  });

  it('should map email unique constraints to the Staff email conflict', () => {
    expect(
      getTherapistUniqueConstraintErrors({ code: '23505', constraint: 'user_email_unique' }, {})
    ).toEqual(['A Staff member with this email already exists.']);
  });

  it('should ignore errors that are not unique violations', () => {
    expect(getTherapistUniqueConstraintErrors(new Error('boom'), { staffCode: 'THR-1' })).toEqual(
      []
    );
  });
});
