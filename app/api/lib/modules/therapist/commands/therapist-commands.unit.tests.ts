import { StatusCodes } from 'http-status-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { auth } from '@/app/lib/auth';
import { roleRepository } from '../../role/repository/role-repository';
import { staffRepository } from '../../staff/repository/staff-repository';
import { therapistRepository } from '../repository/therapist-repository';
import { validateCreateTherapist } from '../validator/create-therapist-validator';
import { validateUpdateTherapist } from '../validator/update-therapist-validator';
import { createTherapistCommand } from './create-therapist-command';
import { updateTherapistCommand } from './update-therapist-command';

vi.mock('@/app/lib/auth', () => ({ auth: { api: { createUser: vi.fn() } } }));
vi.mock('../../role/repository/role-repository', () => ({
  roleRepository: { getSystemRoleByCode: vi.fn() },
}));
vi.mock('../../staff/repository/staff-repository', () => ({
  staffRepository: { deleteAuthUserIfUnprovisioned: vi.fn() },
}));
vi.mock('../repository/therapist-repository', () => ({
  therapistRepository: { createTherapist: vi.fn(), updateTherapist: vi.fn() },
}));
vi.mock('../validator/create-therapist-validator', () => ({ validateCreateTherapist: vi.fn() }));
vi.mock('../validator/update-therapist-validator', () => ({ validateUpdateTherapist: vi.fn() }));

const createUser = vi.mocked(auth.api.createUser);
const roleRepo = vi.mocked(roleRepository);
const staffRepo = vi.mocked(staffRepository);
const therapistRepo = vi.mocked(therapistRepository);
const validateCreate = vi.mocked(validateCreateTherapist);
const validateUpdate = vi.mocked(validateUpdateTherapist);

const createInput = {
  name: 'Meera Nair',
  email: 'meera@example.com',
  password: 'password123',
  staffCode: 'THR-1',
  therapistSkillIds: [],
};

const therapist = {
  id: 4,
  name: 'Meera Nair',
  email: 'meera@example.com',
  phone: null,
  skills: [],
  userId: 'user-4',
  gender: null,
  tenantId: 'tenant-1',
  isActive: true,
  staffCode: 'THR-1',
  createdOn: new Date(),
  modifiedOn: new Date(),
  dateOfBirth: null,
  designation: null,
  qualifications: null,
  registrationNumber: null,
};

describe('Therapist commands', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    validateCreate.mockResolvedValue({ success: true, data: createInput });
    validateUpdate.mockResolvedValue({
      success: true,
      data: { id: 4, payload: { staffCode: 'THR-2' } },
    });
    roleRepo.getSystemRoleByCode.mockResolvedValue({ id: 9 } as never);
    createUser.mockResolvedValue({ user: { id: 'user-4' } } as never);
    staffRepo.deleteAuthUserIfUnprovisioned.mockResolvedValue(true);
    therapistRepo.createTherapist.mockResolvedValue(therapist);
    therapistRepo.updateTherapist.mockResolvedValue(therapist);
  });

  it('should return a duplicate email conflict before creating any Therapist artifacts', async () => {
    const conflict = {
      success: false as const,
      status: StatusCodes.CONFLICT,
      errors: ['A Staff member with this email already exists.'],
    };
    validateCreate.mockResolvedValue(conflict);

    await expect(createTherapistCommand(createInput, 'tenant-1', 'admin-1')).resolves.toEqual(
      conflict
    );
    expect(createUser).not.toHaveBeenCalled();
    expect(therapistRepo.createTherapist).not.toHaveBeenCalled();
  });

  it('should create the login and Therapist with the Tenant Therapist System Role', async () => {
    await expect(createTherapistCommand(createInput, 'tenant-1', 'admin-1')).resolves.toEqual({
      success: true,
      data: therapist,
    });
    expect(roleRepo.getSystemRoleByCode).toHaveBeenCalledWith('tenant-1', 'THERAPIST');
    expect(createUser).toHaveBeenCalledWith({
      body: { name: 'Meera Nair', email: 'meera@example.com', password: 'password123' },
    });
    expect(therapistRepo.createTherapist).toHaveBeenCalledWith({
      ...createInput,
      userId: 'user-4',
      tenantId: 'tenant-1',
      roleId: 9,
      assignedBy: 'admin-1',
    });
    expect(staffRepo.deleteAuthUserIfUnprovisioned).not.toHaveBeenCalled();
  });

  it('should map a duplicate auth email to the Staff email conflict', async () => {
    createUser.mockRejectedValue({ body: { code: 'USER_ALREADY_EXISTS' } });

    await expect(createTherapistCommand(createInput, 'tenant-1', 'admin-1')).resolves.toEqual({
      success: false,
      errors: ['A Staff member with this email already exists.'],
      status: StatusCodes.CONFLICT,
    });
  });

  it('should clean up the auth user and map staff code races to conflict', async () => {
    therapistRepo.createTherapist.mockRejectedValue({
      cause: { code: '23505', constraint: 'staff_profile_tenant_staff_code_idx' },
    });

    await expect(createTherapistCommand(createInput, 'tenant-1', 'admin-1')).resolves.toEqual({
      success: false,
      errors: ["Staff code 'THR-1' already exists."],
      status: StatusCodes.CONFLICT,
    });
    expect(staffRepo.deleteAuthUserIfUnprovisioned).toHaveBeenCalledWith('user-4');
  });

  it('should rethrow unknown create failures', async () => {
    const error = new Error('database unavailable');
    therapistRepo.createTherapist.mockRejectedValue(error);

    await expect(createTherapistCommand(createInput, 'tenant-1', 'admin-1')).rejects.toThrow(error);
  });

  it('should update the Therapist in the Tenant after validation', async () => {
    await expect(updateTherapistCommand('4', 'tenant-1', { staffCode: 'THR-2' })).resolves.toEqual({
      success: true,
      data: therapist,
    });
    expect(validateUpdate).toHaveBeenCalledWith('4', { staffCode: 'THR-2' }, 'tenant-1');
    expect(therapistRepo.updateTherapist).toHaveBeenCalledWith(4, {
      staffCode: 'THR-2',
      tenantId: 'tenant-1',
    });
  });

  it('should return update validation failure and not write', async () => {
    const conflict = {
      success: false as const,
      status: StatusCodes.CONFLICT,
      errors: ["Staff code 'THR-2' already exists."],
    };
    validateUpdate.mockResolvedValue(conflict);

    await expect(updateTherapistCommand('4', 'tenant-1', { staffCode: 'THR-2' })).resolves.toEqual(
      conflict
    );
    expect(therapistRepo.updateTherapist).not.toHaveBeenCalled();
  });

  it('should map update staff code races to conflict', async () => {
    therapistRepo.updateTherapist.mockRejectedValue({
      code: '23505',
      constraint: 'staff_profile_tenant_staff_code_idx',
    });

    await expect(updateTherapistCommand('4', 'tenant-1', { staffCode: 'THR-2' })).resolves.toEqual({
      success: false,
      errors: ["Staff code 'THR-2' already exists."],
      status: StatusCodes.CONFLICT,
    });
  });
});
