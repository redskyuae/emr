import { StatusCodes } from 'http-status-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { doctorCustomScheduleRepository } from '../repository/doctor-custom-schedule-repository';
import { getDoctorCustomScheduleByIdQuery } from './get-doctor-custom-schedule-by-id-query';
import { getDoctorCustomSchedulesQuery } from './get-doctor-custom-schedules-query';

vi.mock('../repository/doctor-custom-schedule-repository', () => ({
  doctorCustomScheduleRepository: {
    getDoctorCustomSchedules: vi.fn(),
    getDoctorCustomScheduleById: vi.fn(),
  },
}));

const repo = vi.mocked(doctorCustomScheduleRepository);
const saved = { id: 5 } as never;

describe('Doctor custom schedule queries', () => {
  beforeEach(() => vi.clearAllMocks());

  it('should not read when params are invalid', async () => {
    await expect(getDoctorCustomSchedulesQuery({})).resolves.toMatchObject({ success: false });
    await expect(getDoctorCustomScheduleByIdQuery('abc', 'tenant-1')).resolves.toEqual({
      success: false,
      errors: ['Doctor custom schedule abc is Invalid.'],
    });
    expect(repo.getDoctorCustomSchedules).not.toHaveBeenCalled();
    expect(repo.getDoctorCustomScheduleById).not.toHaveBeenCalled();
  });

  it('should return the list with its total', async () => {
    repo.getDoctorCustomSchedules.mockResolvedValue({ data: [saved], total: 11 });
    await expect(getDoctorCustomSchedulesQuery({ tenantId: 'tenant-1' })).resolves.toEqual({
      success: true,
      data: [saved],
      total: 11,
    });
  });

  it('should return one Custom Schedule or 404', async () => {
    repo.getDoctorCustomScheduleById.mockResolvedValue(saved);
    await expect(getDoctorCustomScheduleByIdQuery('5', 'tenant-1')).resolves.toEqual({
      success: true,
      data: saved,
    });
    repo.getDoctorCustomScheduleById.mockResolvedValue(undefined);
    await expect(getDoctorCustomScheduleByIdQuery('5', 'tenant-1')).resolves.toEqual({
      success: false,
      status: StatusCodes.NOT_FOUND,
      errors: ['Doctor custom schedule not found'],
    });
  });
});
