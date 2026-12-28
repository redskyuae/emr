import { StatusCodes } from 'http-status-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { appointmentRepository } from '../repository/appointment-repository';
import type { Appointment } from '../schemas/appointment-schema';
import { validateGetTherapistDaySchedule } from '../validator/get-therapist-day-schedule-validator';
import { getTherapistDayScheduleQuery } from './get-therapist-day-schedule-query';

vi.mock('../repository/appointment-repository', () => ({
  appointmentRepository: { getAppointments: vi.fn() },
}));
vi.mock('../validator/get-therapist-day-schedule-validator', () => ({
  validateGetTherapistDaySchedule: vi.fn(),
}));

const repo = vi.mocked(appointmentRepository);
const validate = vi.mocked(validateGetTherapistDaySchedule);

const EVERY_APPOINTMENT = { restricted: false } as const;
const SHANTHI = { id: 8, name: 'Shanthi' };
const ARJUN = { id: 3, name: 'Arjun' };
const LEELA = { id: 5, name: 'Leela' };

function appointment(id: number, therapist: { id: number; name: string } | null) {
  return { id, therapist } as Appointment;
}

const day = [
  appointment(1, SHANTHI),
  appointment(2, ARJUN),
  appointment(3, LEELA),
  appointment(4, null),
];
const dayViewRead = {
  slotDate: '2026-12-16',
  tenantId: 'tenant-1',
  statusCategories: ['SCHEDULED', 'CONFIRMED', 'CHECKED_IN', 'COMPLETED', 'NO_SHOW'],
  page: 1,
  limit: 999,
};

describe('getTherapistDayScheduleQuery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    repo.getAppointments.mockResolvedValue({ data: day, total: day.length });
  });

  it('should return validation failures without reading Appointments', async () => {
    validate.mockResolvedValue({ success: false, errors: ['Therapist 41 is Invalid.'] });

    await expect(getTherapistDayScheduleQuery({}, 'tenant-1', EVERY_APPOINTMENT)).resolves.toEqual({
      success: false,
      errors: ['Therapist 41 is Invalid.'],
    });
    expect(validate).toHaveBeenCalledWith({}, 'tenant-1');
    expect(repo.getAppointments).not.toHaveBeenCalled();
  });

  it('should read the whole day board for every Therapist', async () => {
    validate.mockResolvedValue({
      success: true,
      data: { slotDate: '2026-12-16', tenantId: 'tenant-1' },
    });

    await expect(getTherapistDayScheduleQuery({}, 'tenant-1', EVERY_APPOINTMENT)).resolves.toEqual({
      success: true,
      data: { slotDate: '2026-12-16', therapists: undefined, appointments: day },
    });
    expect(repo.getAppointments).toHaveBeenCalledWith({ ...dayViewRead, therapistId: undefined });
  });

  it('should narrow the read itself to a single picked Therapist', async () => {
    validate.mockResolvedValue({
      success: true,
      data: { slotDate: '2026-12-16', tenantId: 'tenant-1', therapists: [SHANTHI] },
    });
    repo.getAppointments.mockResolvedValue({ data: [day[0]], total: 1 });

    await expect(getTherapistDayScheduleQuery({}, 'tenant-1', EVERY_APPOINTMENT)).resolves.toEqual({
      success: true,
      data: { slotDate: '2026-12-16', therapists: [SHANTHI], appointments: [day[0]] },
    });
    expect(repo.getAppointments).toHaveBeenCalledWith({ ...dayViewRead, therapistId: 8 });
  });

  it('should keep only the picked Therapists when several are picked', async () => {
    validate.mockResolvedValue({
      success: true,
      data: { slotDate: '2026-12-16', tenantId: 'tenant-1', therapists: [SHANTHI, ARJUN] },
    });

    const result = await getTherapistDayScheduleQuery({}, 'tenant-1', EVERY_APPOINTMENT);

    expect(repo.getAppointments).toHaveBeenCalledWith({ ...dayViewRead, therapistId: undefined });
    expect(result).toEqual({
      success: true,
      data: {
        slotDate: '2026-12-16',
        therapists: [SHANTHI, ARJUN],
        appointments: [day[0], day[1]],
      },
    });
  });

  it('should refuse a day with more Appointments than one read holds, advising one Therapist at a time', async () => {
    validate.mockResolvedValue({
      success: true,
      data: { slotDate: '2026-12-16', tenantId: 'tenant-1', therapists: [SHANTHI, ARJUN] },
    });
    repo.getAppointments.mockResolvedValue({ data: day, total: 1_000 });

    await expect(getTherapistDayScheduleQuery({}, 'tenant-1', EVERY_APPOINTMENT)).resolves.toEqual({
      success: false,
      errors: [
        'Too many Appointments on this day to export (1000). Download one Therapist at a time.',
      ],
      status: StatusCodes.CONFLICT,
    });
  });

  it('should refuse a single Therapist with more Appointments than one read holds', async () => {
    validate.mockResolvedValue({
      success: true,
      data: { slotDate: '2026-12-16', tenantId: 'tenant-1', therapists: [SHANTHI] },
    });
    repo.getAppointments.mockResolvedValue({ data: [day[0]], total: 1_000 });

    await expect(getTherapistDayScheduleQuery({}, 'tenant-1', EVERY_APPOINTMENT)).resolves.toEqual({
      success: false,
      errors: ['Too many Appointments for this Therapist to export (1000).'],
      status: StatusCodes.CONFLICT,
    });
  });

  it("should read only a Doctor's own Appointments", async () => {
    validate.mockResolvedValue({
      success: true,
      data: { slotDate: '2026-12-16', tenantId: 'tenant-1', therapists: undefined },
    });

    await getTherapistDayScheduleQuery({}, 'tenant-1', { restricted: true, doctorId: 9 });

    expect(repo.getAppointments).toHaveBeenCalledWith({ ...dayViewRead, doctorId: 9 });
  });

  it('should return an empty day for a Doctor Role with no linked Doctor', async () => {
    validate.mockResolvedValue({
      success: true,
      data: { slotDate: '2026-12-16', tenantId: 'tenant-1', therapists: undefined },
    });

    await expect(
      getTherapistDayScheduleQuery({}, 'tenant-1', { restricted: true, doctorId: null })
    ).resolves.toMatchObject({ success: true, data: { appointments: [] } });
    expect(repo.getAppointments).not.toHaveBeenCalled();
  });
});
