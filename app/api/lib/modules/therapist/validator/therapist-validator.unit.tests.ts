import { StatusCodes } from 'http-status-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { staffRepository } from '../../staff/repository/staff-repository';
import { therapistSkillRepository } from '../../therapist-skill/repository/therapist-skill-repository';
import { therapistRepository } from '../repository/therapist-repository';
import { validateCreateTherapist } from './create-therapist-validator';
import { validateUpdateTherapist } from './update-therapist-validator';

vi.mock('../../staff/repository/staff-repository', () => ({
  staffRepository: { findUserByEmail: vi.fn(), findNonDeletedByStaffCode: vi.fn() },
}));
vi.mock('../../therapist-skill/repository/therapist-skill-repository', () => ({
  therapistSkillRepository: { getActiveSkillsByIds: vi.fn() },
}));
vi.mock('../repository/therapist-repository', () => ({
  therapistRepository: { getTherapistById: vi.fn(), findActiveByRegistrationNumber: vi.fn() },
}));

const staffRepo = vi.mocked(staffRepository);
const skillRepo = vi.mocked(therapistSkillRepository);
const therapistRepo = vi.mocked(therapistRepository);

const createPayload = {
  name: 'Meera Nair',
  email: 'meera@example.com',
  password: 'password123',
  staffCode: 'THR-1',
  registrationNumber: 'REG-1',
};

describe('Therapist validators', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    staffRepo.findUserByEmail.mockResolvedValue(undefined as never);
    staffRepo.findNonDeletedByStaffCode.mockResolvedValue(undefined);
    skillRepo.getActiveSkillsByIds.mockResolvedValue([]);
    therapistRepo.findActiveByRegistrationNumber.mockResolvedValue(undefined);
    therapistRepo.getTherapistById.mockResolvedValue({ id: 4, userId: 'user-4' } as never);
  });

  it('should not call repositories when create schema parsing fails', async () => {
    const result = await validateCreateTherapist({}, 'tenant-1');

    expect(result.success).toBe(false);
    expect(staffRepo.findUserByEmail).not.toHaveBeenCalled();
    expect(staffRepo.findNonDeletedByStaffCode).not.toHaveBeenCalled();
    expect(therapistRepo.findActiveByRegistrationNumber).not.toHaveBeenCalled();
    expect(skillRepo.getActiveSkillsByIds).not.toHaveBeenCalled();
  });

  it('should check create email, staff code and registration uniqueness for the Tenant', async () => {
    await expect(validateCreateTherapist(createPayload, 'tenant-1')).resolves.toEqual({
      success: true,
      data: { ...createPayload, therapistSkillIds: [] },
    });
    expect(staffRepo.findUserByEmail).toHaveBeenCalledWith('meera@example.com');
    expect(staffRepo.findNonDeletedByStaffCode).toHaveBeenCalledWith('tenant-1', 'THR-1', {
      excludeUserId: undefined,
    });
    expect(therapistRepo.findActiveByRegistrationNumber).toHaveBeenCalledWith('tenant-1', 'REG-1', {
      excludeId: undefined,
    });
  });

  it('should return a duplicate email as a conflict on create', async () => {
    staffRepo.findUserByEmail.mockResolvedValue({ id: 'user-2' } as never);

    await expect(validateCreateTherapist(createPayload, 'tenant-1')).resolves.toEqual({
      success: false,
      status: StatusCodes.CONFLICT,
      errors: ['A Staff member with this email already exists.'],
    });
  });

  it('should return every duplicate field as one conflict on create', async () => {
    staffRepo.findUserByEmail.mockResolvedValue({ id: 'user-2' } as never);
    staffRepo.findNonDeletedByStaffCode.mockResolvedValue({ id: 'staff-2' } as never);
    therapistRepo.findActiveByRegistrationNumber.mockResolvedValue({ id: 3 } as never);

    await expect(validateCreateTherapist(createPayload, 'tenant-1')).resolves.toEqual({
      success: false,
      status: StatusCodes.CONFLICT,
      errors: [
        'A Staff member with this email already exists.',
        "Staff code 'THR-1' already exists.",
        'Therapist registration number REG-1 already exists.',
      ],
    });
  });

  it('should exclude the Therapist itself from update uniqueness checks', async () => {
    await expect(
      validateUpdateTherapist('4', { staffCode: 'THR-2', registrationNumber: 'REG-2' }, 'tenant-1')
    ).resolves.toEqual({
      success: true,
      data: { id: 4, payload: { staffCode: 'THR-2', registrationNumber: 'REG-2' } },
    });
    expect(staffRepo.findNonDeletedByStaffCode).toHaveBeenCalledWith('tenant-1', 'THR-2', {
      excludeUserId: 'user-4',
    });
    expect(therapistRepo.findActiveByRegistrationNumber).toHaveBeenCalledWith('tenant-1', 'REG-2', {
      excludeId: 4,
    });
    expect(staffRepo.findUserByEmail).not.toHaveBeenCalled();
  });

  it('should return a duplicate staff code as a conflict on update', async () => {
    staffRepo.findNonDeletedByStaffCode.mockResolvedValue({ id: 'staff-2' } as never);

    await expect(validateUpdateTherapist('4', { staffCode: 'THR-2' }, 'tenant-1')).resolves.toEqual(
      {
        success: false,
        status: StatusCodes.CONFLICT,
        errors: ["Staff code 'THR-2' already exists."],
      }
    );
  });

  it('should not run uniqueness checks when the Therapist is not found', async () => {
    therapistRepo.getTherapistById.mockResolvedValue(undefined);

    await expect(validateUpdateTherapist('4', { staffCode: 'THR-2' }, 'tenant-1')).resolves.toEqual(
      {
        success: false,
        errors: ['Therapist not found'],
        status: StatusCodes.NOT_FOUND,
      }
    );
    expect(staffRepo.findNonDeletedByStaffCode).not.toHaveBeenCalled();
    expect(therapistRepo.findActiveByRegistrationNumber).not.toHaveBeenCalled();
  });
});
