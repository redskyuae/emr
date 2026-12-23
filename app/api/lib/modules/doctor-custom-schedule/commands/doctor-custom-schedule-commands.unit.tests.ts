import { StatusCodes } from 'http-status-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { doctorCustomScheduleRepository } from '../repository/doctor-custom-schedule-repository';
import { validateCreateDoctorCustomSchedule } from '../validator/create-doctor-custom-schedule-validator';
import { validateDeleteDoctorCustomSchedule } from '../validator/delete-doctor-custom-schedule-validator';
import { validateUpdateDoctorCustomSchedule } from '../validator/update-doctor-custom-schedule-validator';
import { createDoctorCustomScheduleCommand } from './create-doctor-custom-schedule-command';
import { deleteDoctorCustomScheduleCommand } from './delete-doctor-custom-schedule-command';
import { updateDoctorCustomScheduleCommand } from './update-doctor-custom-schedule-command';

vi.mock('../repository/doctor-custom-schedule-repository', () => ({
  doctorCustomScheduleRepository: {
    createDoctorCustomSchedule: vi.fn(),
    deleteDoctorCustomSchedule: vi.fn(),
    updateDoctorCustomSchedule: vi.fn(),
  },
}));
vi.mock('../validator/create-doctor-custom-schedule-validator', () => ({
  validateCreateDoctorCustomSchedule: vi.fn(),
}));
vi.mock('../validator/delete-doctor-custom-schedule-validator', () => ({
  validateDeleteDoctorCustomSchedule: vi.fn(),
}));
vi.mock('../validator/update-doctor-custom-schedule-validator', () => ({
  validateUpdateDoctorCustomSchedule: vi.fn(),
}));

const repo = vi.mocked(doctorCustomScheduleRepository);
const validateCreate = vi.mocked(validateCreateDoctorCustomSchedule);
const validateDelete = vi.mocked(validateDeleteDoctorCustomSchedule);
const validateUpdate = vi.mocked(validateUpdateDoctorCustomSchedule);
const failure = { success: false as const, errors: ['Invalid'], status: StatusCodes.CONFLICT };
const notFound = {
  success: false,
  status: StatusCodes.NOT_FOUND,
  errors: ['Doctor custom schedule not found'],
};
const saved = { id: 5, type: 'LEAVE' } as never;

describe('Doctor custom schedule commands', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    validateCreate.mockResolvedValue({ success: true, data: { doctorId: 2 } as never });
    validateUpdate.mockResolvedValue({ success: true, data: { id: 5, doctorId: 2 } as never });
    validateDelete.mockResolvedValue({
      success: true,
      data: { id: 5, today: '2026-12-10', tenantId: 'tenant-1' },
    });
    repo.createDoctorCustomSchedule.mockResolvedValue(saved);
    repo.updateDoctorCustomSchedule.mockResolvedValue(saved);
    repo.deleteDoctorCustomSchedule.mockResolvedValue(saved);
  });

  it('should not write when validation fails', async () => {
    validateCreate.mockResolvedValue(failure);
    validateUpdate.mockResolvedValue(failure);
    validateDelete.mockResolvedValue(failure);
    await expect(createDoctorCustomScheduleCommand({}, 'tenant-1')).resolves.toEqual(failure);
    await expect(updateDoctorCustomScheduleCommand(5, {}, 'tenant-1')).resolves.toEqual(failure);
    await expect(deleteDoctorCustomScheduleCommand(5, 'tenant-1')).resolves.toEqual(failure);
    expect(repo.createDoctorCustomSchedule).not.toHaveBeenCalled();
    expect(repo.updateDoctorCustomSchedule).not.toHaveBeenCalled();
    expect(repo.deleteDoctorCustomSchedule).not.toHaveBeenCalled();
  });

  it('should save for the Tenant', async () => {
    const success = { success: true, data: saved };
    await expect(createDoctorCustomScheduleCommand({}, 'tenant-1')).resolves.toEqual(success);
    await expect(updateDoctorCustomScheduleCommand(5, {}, 'tenant-1')).resolves.toEqual(success);
    await expect(deleteDoctorCustomScheduleCommand(5, 'tenant-1')).resolves.toEqual(success);
    expect(repo.createDoctorCustomSchedule).toHaveBeenCalledWith({
      doctorId: 2,
      tenantId: 'tenant-1',
    });
    expect(repo.updateDoctorCustomSchedule).toHaveBeenCalledWith({
      id: 5,
      doctorId: 2,
      tenantId: 'tenant-1',
    });
  });

  it('should return 404 when it was deleted meanwhile', async () => {
    repo.updateDoctorCustomSchedule.mockResolvedValue(undefined);
    repo.deleteDoctorCustomSchedule.mockResolvedValue(undefined);
    await expect(updateDoctorCustomScheduleCommand(5, {}, 'tenant-1')).resolves.toEqual(notFound);
    await expect(deleteDoctorCustomScheduleCommand(5, 'tenant-1')).resolves.toEqual(notFound);
  });
});
