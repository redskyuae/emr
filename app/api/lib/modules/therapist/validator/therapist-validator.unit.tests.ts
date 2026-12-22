import { StatusCodes } from 'http-status-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { therapistRepository } from '../repository/therapist-repository';
import { validateCreateTherapist } from './create-therapist-validator';
import { validateTherapistSkillReferences } from './therapist-skill-reference-validator';
import { validateTherapistUniqueness } from './therapist-uniqueness-validator';
import { validateUpdateTherapist } from './update-therapist-validator';

vi.mock('../repository/therapist-repository', () => ({
  therapistRepository: { getTherapistById: vi.fn() },
}));
vi.mock('./therapist-uniqueness-validator', () => ({ validateTherapistUniqueness: vi.fn() }));
vi.mock('./therapist-skill-reference-validator', () => ({
  validateTherapistSkillReferences: vi.fn(),
}));

const therapistRepo = vi.mocked(therapistRepository);
const validateUniqueness = vi.mocked(validateTherapistUniqueness);
const validateSkills = vi.mocked(validateTherapistSkillReferences);

const createPayload = {
  name: 'Meera Nair',
  email: 'meera@example.com',
  password: 'password123',
  staffCode: 'THR-1',
};

const emailConflict = {
  success: false as const,
  status: StatusCodes.CONFLICT,
  errors: ['A Staff member with this email already exists.'],
};

describe('Therapist validators', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    validateUniqueness.mockResolvedValue({ success: true, data: undefined });
    validateSkills.mockResolvedValue({ success: true, data: undefined });
    therapistRepo.getTherapistById.mockResolvedValue({ id: 4, userId: 'user-4' } as never);
  });

  it('should not run uniqueness checks when create schema parsing fails', async () => {
    const result = await validateCreateTherapist({}, 'tenant-1');

    expect(result.success).toBe(false);
    expect(validateUniqueness).not.toHaveBeenCalled();
  });

  it('should check create email, staff code and registration uniqueness for the Tenant', async () => {
    await validateCreateTherapist(createPayload, 'tenant-1');

    expect(validateUniqueness).toHaveBeenCalledWith(
      'tenant-1',
      expect.objectContaining({ email: 'meera@example.com', staffCode: 'THR-1' })
    );
  });

  it('should return a duplicate email as a conflict on create', async () => {
    validateUniqueness.mockResolvedValue(emailConflict);

    await expect(validateCreateTherapist(createPayload, 'tenant-1')).resolves.toEqual(
      emailConflict
    );
  });

  it('should exclude the Therapist itself from update uniqueness checks', async () => {
    await validateUpdateTherapist('4', { staffCode: 'THR-2' }, 'tenant-1');

    expect(validateUniqueness).toHaveBeenCalledWith(
      'tenant-1',
      { staffCode: 'THR-2', registrationNumber: undefined },
      { excludeId: 4, excludeUserId: 'user-4' }
    );
  });

  it('should not run uniqueness checks when the Therapist is not found', async () => {
    therapistRepo.getTherapistById.mockResolvedValue(undefined);

    await expect(validateUpdateTherapist('4', { name: 'Meera' }, 'tenant-1')).resolves.toEqual({
      success: false,
      errors: ['Therapist not found'],
      status: StatusCodes.NOT_FOUND,
    });
    expect(validateUniqueness).not.toHaveBeenCalled();
  });
});
