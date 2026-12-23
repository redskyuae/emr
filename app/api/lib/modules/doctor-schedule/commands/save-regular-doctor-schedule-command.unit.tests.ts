import { beforeEach, describe, expect, it, vi } from 'vitest';

import { doctorScheduleRepository } from '../repository/doctor-schedule-repository';
import { validateSaveRegularDoctorSchedule } from '../validator/save-regular-doctor-schedule-validator';
import { saveRegularDoctorScheduleCommand } from './save-regular-doctor-schedule-command';

vi.mock('../repository/doctor-schedule-repository', () => ({
  doctorScheduleRepository: { saveRegularDoctorSchedule: vi.fn() },
}));
vi.mock('../validator/save-regular-doctor-schedule-validator', () => ({
  validateSaveRegularDoctorSchedule: vi.fn(),
}));

const repo = vi.mocked(doctorScheduleRepository);
const validate = vi.mocked(validateSaveRegularDoctorSchedule);

describe('saveRegularDoctorScheduleCommand', () => {
  beforeEach(() => vi.clearAllMocks());

  it('should not write when validation fails', async () => {
    const failure = { success: false as const, errors: ['Invalid'] };
    validate.mockResolvedValue(failure);
    await expect(saveRegularDoctorScheduleCommand({}, 'tenant-1')).resolves.toEqual(failure);
    expect(repo.saveRegularDoctorSchedule).not.toHaveBeenCalled();
  });

  it('should save the validated schedule for the Tenant', async () => {
    validate.mockResolvedValue({ success: true, data: { doctorId: 2 } as never });
    repo.saveRegularDoctorSchedule.mockResolvedValue({ id: 9 } as never);
    await expect(saveRegularDoctorScheduleCommand({}, 'tenant-1')).resolves.toEqual({
      success: true,
      data: { id: 9 },
    });
    expect(repo.saveRegularDoctorSchedule).toHaveBeenCalledWith({
      doctorId: 2,
      tenantId: 'tenant-1',
    });
  });
});
