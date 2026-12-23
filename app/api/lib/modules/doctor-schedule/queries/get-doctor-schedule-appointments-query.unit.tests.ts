import { beforeEach, describe, expect, it, vi } from 'vitest';

import { appointmentRepository } from '../../appointment/repository/appointment-repository';
import { doctorCustomScheduleRepository } from '../../doctor-custom-schedule/repository/doctor-custom-schedule-repository';
import { doctorScheduleRepository } from '../repository/doctor-schedule-repository';
import { validateGetDoctorScheduleAppointments } from '../validator/get-doctor-schedule-appointments-validator';
import { getDoctorScheduleAppointmentsQuery } from './get-doctor-schedule-appointments-query';

vi.mock('../../appointment/repository/appointment-repository', () => ({
  appointmentRepository: { getOpenConsultations: vi.fn() },
}));
vi.mock('../../doctor-custom-schedule/repository/doctor-custom-schedule-repository', () => ({
  doctorCustomScheduleRepository: { getDoctorCustomSchedules: vi.fn() },
}));
vi.mock('../repository/doctor-schedule-repository', () => ({
  doctorScheduleRepository: { getDoctorSchedules: vi.fn() },
}));
vi.mock('../validator/get-doctor-schedule-appointments-validator', () => ({
  validateGetDoctorScheduleAppointments: vi.fn(),
}));

const appointments = vi.mocked(appointmentRepository);
const customs = vi.mocked(doctorCustomScheduleRepository);
const schedules = vi.mocked(doctorScheduleRepository);
const validate = vi.mocked(validateGetDoctorScheduleAppointments);
const booked = (id: number, slotDate: string, startTime: string, endTime: string) => ({
  id,
  endTime,
  doctorId: 1,
  slotDate,
  startTime,
  patientName: 'Fatima Noor',
  bookingNumber: `APT-${id}`,
});
const params = {
  tenantId: 'tenant-1',
  fromDate: '2026-12-07',
  now: { date: '2026-12-07', time: '10:00' },
};

describe('getDoctorScheduleAppointmentsQuery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    validate.mockResolvedValue({ success: true, data: params });
    appointments.getOpenConsultations.mockResolvedValue([
      booked(1, '2026-12-07', '09:00', '09:30'),
      booked(2, '2026-12-07', '11:00', '11:30'),
      booked(3, '2026-12-08', '09:00', '09:30'),
      booked(4, '2026-12-09', '12:45', '13:15'),
    ]);
    schedules.getDoctorSchedules.mockResolvedValue({
      total: 1,
      data: [
        {
          doctorId: 1,
          cycleWeeks: 1,
          slotFromDate: '2026-12-01',
          slotToDate: '2026-12-31',
          slotDurationMinutes: 30,
          cycleDays: [{ rotaId: 5, cycleDay: null }],
          rotaDetails: [{ rotaId: 5, rotaName: 'AM', fromTime: '08:00', toTime: '13:00' }],
        } as never,
      ],
    });
    customs.getDoctorCustomSchedules.mockResolvedValue({
      total: 1,
      data: [
        {
          type: 'LEAVE',
          doctorId: 1,
          fromDate: '2026-12-08',
          toDate: '2026-12-08',
          rotaDetails: [],
        } as never,
      ],
    });
  });

  it('should not read anything when validation fails', async () => {
    validate.mockResolvedValue({ success: false, errors: ['Invalid'] });
    await expect(getDoctorScheduleAppointmentsQuery({})).resolves.toEqual({
      success: false,
      errors: ['Invalid'],
    });
    expect(appointments.getOpenConsultations).not.toHaveBeenCalled();
  });

  it('should leave out Appointments that already ended today', async () => {
    const result = await getDoctorScheduleAppointmentsQuery({});
    expect(result).toMatchObject({ success: true, total: 3 });
    expect(schedules.getDoctorSchedules).not.toHaveBeenCalled();
  });

  it('should keep only Appointments outside the hours of the Doctor', async () => {
    validate.mockResolvedValue({ success: true, data: { ...params, outsideHours: true } });
    const result = await getDoctorScheduleAppointmentsQuery({});
    expect(result.success && result.data.map((appointment) => appointment.id)).toEqual([3, 4]);
    expect(customs.getDoctorCustomSchedules).toHaveBeenCalledWith({
      limit: 999,
      doctorId: 1,
      tenantId: 'tenant-1',
      fromDate: '2026-12-07',
      toDate: '2026-12-09',
    });
  });
});
