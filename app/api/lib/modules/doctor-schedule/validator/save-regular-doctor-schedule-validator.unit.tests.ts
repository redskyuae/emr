import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { doctorRotaRepository } from '../../doctor-rota/repository/doctor-rota-repository';
import { doctorRepository } from '../../doctor/repository/doctor-repository';
import { tenantRepository } from '../../tenant/repository/tenant-repository';
import { validateGetDoctorScheduleAppointments } from './get-doctor-schedule-appointments-validator';
import { validateSaveRegularDoctorSchedule } from './save-regular-doctor-schedule-validator';

vi.mock('../../doctor/repository/doctor-repository', () => ({
  doctorRepository: { getDoctorById: vi.fn() },
}));
vi.mock('../../tenant/repository/tenant-repository', () => ({
  tenantRepository: { getTenantById: vi.fn() },
}));
vi.mock('../../doctor-rota/repository/doctor-rota-repository', () => ({
  doctorRotaRepository: { getActiveDoctorRotasByIds: vi.fn() },
}));

const doctorRepo = vi.mocked(doctorRepository);
const tenantRepo = vi.mocked(tenantRepository);
const rotaRepo = vi.mocked(doctorRotaRepository);
const rota = (id: number, fromTime: string, toTime: string) =>
  ({ id, fromTime, toTime, name: `Rota ${id}` }) as never;
const payload = {
  doctorId: 2,
  cycleWeeks: 1,
  slotFromDate: '2026-12-08',
  slotToDate: '2026-12-31',
  slotDurationMinutes: 15,
  days: [{ cycleDay: 0, rotaIds: [3, 4] }],
};

describe('Regular Schedule validators', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    // Already 8 December in Asia/Kolkata.
    vi.setSystemTime(new Date('2026-12-07T20:00:00Z'));
    tenantRepo.getTenantById.mockResolvedValue({ timeZone: 'Asia/Kolkata' } as never);
    doctorRepo.getDoctorById.mockResolvedValue({ id: 2, isActive: true } as never);
    rotaRepo.getActiveDoctorRotasByIds.mockResolvedValue([
      rota(3, '08:00', '12:00'),
      rota(4, '12:00', '16:00'),
    ]);
  });

  afterEach(() => vi.useRealTimers());

  it('should accept a schedule that starts today in the Tenant time zone', async () => {
    await expect(validateSaveRegularDoctorSchedule(payload, 'tenant-1')).resolves.toEqual({
      success: true,
      data: payload,
    });
    expect(rotaRepo.getActiveDoctorRotasByIds).toHaveBeenCalledWith([3, 4], 'tenant-1');
  });

  it('should not read anything when the payload is invalid', async () => {
    const result = await validateSaveRegularDoctorSchedule({}, 'tenant-1');
    expect(result.success).toBe(false);
    expect(tenantRepo.getTenantById).not.toHaveBeenCalled();
    expect(doctorRepo.getDoctorById).not.toHaveBeenCalled();
    expect(rotaRepo.getActiveDoctorRotasByIds).not.toHaveBeenCalled();
  });

  it('should reject a start date before today', async () => {
    await expect(
      validateSaveRegularDoctorSchedule({ ...payload, slotFromDate: '2026-12-07' }, 'tenant-1')
    ).resolves.toEqual({ success: false, errors: ['Slot from date cannot be in the past.'] });
  });

  it('should reject a missing or inactive Doctor', async () => {
    const error = { success: false, errors: ['Doctor 2 is Invalid.'] };
    doctorRepo.getDoctorById.mockResolvedValue(undefined);
    await expect(validateSaveRegularDoctorSchedule(payload, 'tenant-1')).resolves.toEqual(error);
    doctorRepo.getDoctorById.mockResolvedValue({ id: 2, isActive: false } as never);
    await expect(validateSaveRegularDoctorSchedule(payload, 'tenant-1')).resolves.toEqual(error);
  });

  it('should reject a rota that is not an active one of the Tenant', async () => {
    rotaRepo.getActiveDoctorRotasByIds.mockResolvedValue([rota(3, '08:00', '12:00')]);
    await expect(validateSaveRegularDoctorSchedule(payload, 'tenant-1')).resolves.toEqual({
      success: false,
      errors: ['One or more Doctor rotas are invalid.'],
    });
  });

  it('should reject overlapping rotas only when they are on the same day', async () => {
    rotaRepo.getActiveDoctorRotasByIds.mockResolvedValue([
      rota(3, '08:00', '13:00'),
      rota(4, '12:00', '16:00'),
    ]);
    await expect(validateSaveRegularDoctorSchedule(payload, 'tenant-1')).resolves.toEqual({
      success: false,
      errors: ['Doctor rotas on the same day cannot overlap.'],
    });
    const days = [
      { cycleDay: 0, rotaIds: [3] },
      { cycleDay: 1, rotaIds: [4] },
    ];
    await expect(
      validateSaveRegularDoctorSchedule({ ...payload, days }, 'tenant-1')
    ).resolves.toMatchObject({ success: true });
  });

  it('should fail when the Tenant cannot be found', async () => {
    tenantRepo.getTenantById.mockResolvedValue(undefined);
    await expect(validateSaveRegularDoctorSchedule(payload, 'tenant-1')).resolves.toEqual({
      success: false,
      errors: ['Tenant not found'],
    });
  });

  it('should never look for Appointments before today', async () => {
    await expect(
      validateGetDoctorScheduleAppointments({ tenantId: 'tenant-1', fromDate: '2026-12-01' })
    ).resolves.toMatchObject({ success: true, data: { fromDate: '2026-12-08' } });
    await expect(
      validateGetDoctorScheduleAppointments({ tenantId: 'tenant-1', fromDate: '2026-12-20' })
    ).resolves.toMatchObject({
      success: true,
      data: { fromDate: '2026-12-20', now: { date: '2026-12-08', time: '01:30' } },
    });
  });

  it('should reject invalid Appointment params without reading the Tenant', async () => {
    const result = await validateGetDoctorScheduleAppointments({
      tenantId: 'tenant-1',
      doctorId: 'x',
    });
    expect(result.success).toBe(false);
    expect(tenantRepo.getTenantById).not.toHaveBeenCalled();
  });
});
