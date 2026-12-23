import { StatusCodes } from 'http-status-codes';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { doctorRotaRepository } from '../../doctor-rota/repository/doctor-rota-repository';
import { doctorRepository } from '../../doctor/repository/doctor-repository';
import { tenantRepository } from '../../tenant/repository/tenant-repository';
import { doctorCustomScheduleRepository } from '../repository/doctor-custom-schedule-repository';
import { validateCreateDoctorCustomSchedule } from './create-doctor-custom-schedule-validator';
import { validateDeleteDoctorCustomSchedule } from './delete-doctor-custom-schedule-validator';
import { validateGetDoctorCustomScheduleById } from './get-doctor-custom-schedule-by-id-validator';
import { validateGetDoctorCustomSchedules } from './get-doctor-custom-schedules-validator';
import { validateUpdateDoctorCustomSchedule } from './update-doctor-custom-schedule-validator';

vi.mock('../../doctor/repository/doctor-repository', () => ({
  doctorRepository: { getDoctorById: vi.fn() },
}));
vi.mock('../../tenant/repository/tenant-repository', () => ({
  tenantRepository: { getTenantById: vi.fn() },
}));
vi.mock('../../doctor-rota/repository/doctor-rota-repository', () => ({
  doctorRotaRepository: { getActiveDoctorRotasByIds: vi.fn() },
}));
vi.mock('../repository/doctor-custom-schedule-repository', () => ({
  doctorCustomScheduleRepository: { getDoctorCustomScheduleById: vi.fn() },
}));

const repo = vi.mocked(doctorCustomScheduleRepository);
const doctorRepo = vi.mocked(doctorRepository);
const tenantRepo = vi.mocked(tenantRepository);
const rotaRepo = vi.mocked(doctorRotaRepository);
const payload = {
  type: 'HOURS',
  doctorId: 2,
  fromDate: '2026-12-10',
  toDate: '2026-12-12',
  rotaIds: [3],
};

describe('Doctor custom schedule validators', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-10T06:00:00Z'));
    tenantRepo.getTenantById.mockResolvedValue({ timeZone: 'Asia/Dubai' } as never);
    doctorRepo.getDoctorById.mockResolvedValue({ id: 2, isActive: true } as never);
    rotaRepo.getActiveDoctorRotasByIds.mockResolvedValue([
      { id: 3, fromTime: '08:00', toTime: '12:00' } as never,
    ]);
    repo.getDoctorCustomScheduleById.mockResolvedValue({ toDate: '2026-12-10' } as never);
  });

  afterEach(() => vi.useRealTimers());

  it('should return the parsed payload and the Tenant date', async () => {
    await expect(validateCreateDoctorCustomSchedule(payload, 'tenant-1')).resolves.toEqual({
      success: true,
      data: { ...payload, today: '2026-12-10' },
    });
  });

  it('should not read anything when the payload is invalid', async () => {
    const result = await validateCreateDoctorCustomSchedule({}, 'tenant-1');
    expect(result.success).toBe(false);
    expect(tenantRepo.getTenantById).not.toHaveBeenCalled();
    expect(doctorRepo.getDoctorById).not.toHaveBeenCalled();
  });

  it('should reject past dates, an unknown Doctor and an unknown rota', async () => {
    await expect(
      validateCreateDoctorCustomSchedule({ ...payload, fromDate: '2026-12-09' }, 'tenant-1')
    ).resolves.toEqual({ success: false, errors: ['From date cannot be in the past.'] });

    rotaRepo.getActiveDoctorRotasByIds.mockResolvedValue([]);
    await expect(validateCreateDoctorCustomSchedule(payload, 'tenant-1')).resolves.toEqual({
      success: false,
      errors: ['One or more Doctor rotas are invalid.'],
    });

    doctorRepo.getDoctorById.mockResolvedValue(undefined);
    await expect(validateCreateDoctorCustomSchedule(payload, 'tenant-1')).resolves.toEqual({
      success: false,
      errors: ['Doctor 2 is Invalid.'],
    });
  });

  it('should add the id on update', async () => {
    await expect(validateUpdateDoctorCustomSchedule('7', payload, 'tenant-1')).resolves.toEqual({
      success: true,
      data: { ...payload, id: 7, today: '2026-12-10' },
    });
  });

  it('should not look for the Custom Schedule when the update payload is invalid', async () => {
    const result = await validateUpdateDoctorCustomSchedule('7', {}, 'tenant-1');
    expect(result.success).toBe(false);
    expect(repo.getDoctorCustomScheduleById).not.toHaveBeenCalled();
  });

  it('should return 404 for a missing Custom Schedule', async () => {
    repo.getDoctorCustomScheduleById.mockResolvedValue(undefined);
    const missing = {
      success: false,
      status: StatusCodes.NOT_FOUND,
      errors: ['Doctor custom schedule not found'],
    };
    await expect(validateDeleteDoctorCustomSchedule('7', 'tenant-1')).resolves.toEqual(missing);
    await expect(validateUpdateDoctorCustomSchedule('7', payload, 'tenant-1')).resolves.toEqual(
      missing
    );
  });

  it('should return 409 for a Custom Schedule that is over', async () => {
    repo.getDoctorCustomScheduleById.mockResolvedValue({ toDate: '2026-12-09' } as never);
    await expect(validateDeleteDoctorCustomSchedule('7', 'tenant-1')).resolves.toEqual({
      success: false,
      status: StatusCodes.CONFLICT,
      errors: ['A Custom Schedule that is over cannot be changed.'],
    });
  });

  it('should name an invalid ID without reading anything', async () => {
    const invalid = { success: false, errors: ['Doctor custom schedule abc is Invalid.'] };
    expect(validateGetDoctorCustomScheduleById('abc', 'tenant-1')).toEqual(invalid);
    await expect(validateDeleteDoctorCustomSchedule('abc', 'tenant-1')).resolves.toEqual(invalid);
    expect(repo.getDoctorCustomScheduleById).not.toHaveBeenCalled();
  });

  it('should require a Tenant for lists', () => {
    expect(validateGetDoctorCustomSchedules({})).toMatchObject({ success: false });
    expect(validateGetDoctorCustomSchedules({ tenantId: 't' })).toEqual({
      success: true,
      data: { tenantId: 't' },
    });
  });
});
