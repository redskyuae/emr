import { StatusCodes } from 'http-status-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { appointmentRepository } from '../repository/appointment-repository';
import { validateRescheduleAppointment } from '../validator/reschedule-appointment-validator';
import { rescheduleAppointmentCommand } from './reschedule-appointment-command';

vi.mock('../repository/appointment-repository', () => ({
  appointmentRepository: { rescheduleAppointment: vi.fn() },
}));
vi.mock('../validator/reschedule-appointment-validator', () => ({
  validateRescheduleAppointment: vi.fn(),
}));

const repo = vi.mocked(appointmentRepository);
const validate = vi.mocked(validateRescheduleAppointment);

describe('rescheduleAppointmentCommand', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should return validation failure without writing', async () => {
    validate.mockResolvedValue({
      success: false,
      errors: ['Appointment cannot be rescheduled.'],
      status: StatusCodes.CONFLICT,
    });

    await expect(rescheduleAppointmentCommand('10', {}, 'tenant-1')).resolves.toEqual({
      success: false,
      errors: ['Appointment cannot be rescheduled.'],
      status: StatusCodes.CONFLICT,
    });
    expect(repo.rescheduleAppointment).not.toHaveBeenCalled();
  });

  it('should return the rescheduled Appointment on repository success', async () => {
    const data = {
      id: 10,
      tenantId: 'tenant-1',
      timeZone: 'Asia/Kolkata',
      bookingPath: 'PROCEDURE' as const,
      rescheduleReason: 'Patient requested a later time',
      slotDate: '2099-12-31',
      startTime: '11:00',
      endTime: '12:00',
    };
    const updated = { id: 10, bookingNumber: 'APT-1001', doctor: null } as never;
    validate.mockResolvedValue({ success: true, data: { ...data, previousDoctorId: null } });
    repo.rescheduleAppointment.mockResolvedValue({ success: true, data: updated });

    await expect(
      rescheduleAppointmentCommand('10', { bookingPath: 'PROCEDURE' }, 'tenant-1')
    ).resolves.toEqual({
      success: true,
      data: updated,
      timeZone: 'Asia/Kolkata',
      doctorChanged: false,
    });
    expect(repo.rescheduleAppointment).toHaveBeenCalledWith(data);
  });

  it('should report whether the rescheduled Consultation moved to another Doctor', async () => {
    const data = {
      id: 10,
      tenantId: 'tenant-1',
      timeZone: 'Asia/Kolkata',
      bookingPath: 'CONSULTATION' as const,
      rescheduleReason: 'Doctor requested a schedule change',
      doctorId: 2,
      slotDate: '2099-12-31',
      doctorRotaId: 8,
      slotTimes: ['14:00'],
    };
    const updated = { id: 10, doctor: { id: 2, name: 'Dr. Iqbal' } } as never;
    validate.mockResolvedValue({ success: true, data: { ...data, previousDoctorId: 1 } });
    repo.rescheduleAppointment.mockResolvedValue({ success: true, data: updated });

    await expect(rescheduleAppointmentCommand('10', {}, 'tenant-1')).resolves.toMatchObject({
      success: true,
      doctorChanged: true,
    });
    expect(repo.rescheduleAppointment).toHaveBeenCalledWith(data);
  });

  it('should map a concurrent slot conflict to a clean conflict response', async () => {
    validate.mockResolvedValue({
      success: true,
      data: {
        id: 10,
        tenantId: 'tenant-1',
        timeZone: 'Asia/Kolkata',
        previousDoctorId: null,
        bookingPath: 'CONSULTATION',
        rescheduleReason: 'Doctor requested a schedule change',
        doctorId: 2,
        slotDate: '2099-12-31',
        doctorRotaId: 8,
        slotTimes: ['14:00'],
      },
    });
    repo.rescheduleAppointment.mockResolvedValue({ success: false, outcome: 'slot-unavailable' });

    await expect(rescheduleAppointmentCommand('10', {}, 'tenant-1')).resolves.toEqual({
      success: false,
      status: StatusCodes.CONFLICT,
      errors: ['One or more selected Doctor slots are no longer available.'],
    });
  });

  it('should map a Procedure resource conflict to a clean conflict response', async () => {
    validate.mockResolvedValue({
      success: true,
      data: {
        id: 10,
        tenantId: 'tenant-1',
        timeZone: 'Asia/Kolkata',
        previousDoctorId: null,
        bookingPath: 'PROCEDURE',
        rescheduleReason: 'Therapist is unavailable',
        slotDate: '2099-12-31',
        startTime: '11:00',
        endTime: '12:00',
      },
    });
    repo.rescheduleAppointment.mockResolvedValue({
      success: false,
      outcome: 'resource-unavailable',
    });

    await expect(rescheduleAppointmentCommand('10', {}, 'tenant-1')).resolves.toEqual({
      success: false,
      status: StatusCodes.CONFLICT,
      errors: ['The selected Room or Therapist is no longer available.'],
    });
  });

  it('should map an overlapping Patient Appointment to a clean conflict response', async () => {
    validate.mockResolvedValue({
      success: true,
      data: {
        id: 10,
        tenantId: 'tenant-1',
        timeZone: 'Asia/Kolkata',
        previousDoctorId: null,
        bookingPath: 'PROCEDURE',
        rescheduleReason: 'Therapist is unavailable',
        slotDate: '2099-12-31',
        startTime: '11:00',
        endTime: '12:00',
      },
    });
    repo.rescheduleAppointment.mockResolvedValue({
      success: false,
      outcome: 'patient-unavailable',
    });

    await expect(rescheduleAppointmentCommand('10', {}, 'tenant-1')).resolves.toEqual({
      success: false,
      status: StatusCodes.CONFLICT,
      errors: ['The Patient already has an Appointment that overlaps the selected time.'],
    });
  });

  it('should map the slot reservation unique constraint to a conflict response', async () => {
    validate.mockResolvedValue({
      success: true,
      data: {
        id: 10,
        tenantId: 'tenant-1',
        timeZone: 'Asia/Kolkata',
        previousDoctorId: null,
        bookingPath: 'CONSULTATION',
        rescheduleReason: 'Doctor requested a schedule change',
        doctorId: 2,
        slotDate: '2099-12-31',
        doctorRotaId: 8,
        slotTimes: ['14:00'],
      },
    });
    repo.rescheduleAppointment.mockRejectedValue({
      cause: {
        code: '23505',
        constraint: 'appointment_slot_reservation_active_doctor_slot_idx',
      },
    });

    await expect(rescheduleAppointmentCommand('10', {}, 'tenant-1')).resolves.toEqual({
      success: false,
      status: StatusCodes.CONFLICT,
      errors: ['One or more selected Doctor slots are no longer available.'],
    });
  });

  it('should map a Consultation moved to a Doctor slot that has ended to a past-slot error', async () => {
    validate.mockResolvedValue({
      success: true,
      data: {
        id: 10,
        tenantId: 'tenant-1',
        timeZone: 'Asia/Kolkata',
        previousDoctorId: null,
        bookingPath: 'CONSULTATION',
        rescheduleReason: 'Patient arrived early',
        doctorId: 2,
        slotDate: '2026-07-16',
        doctorRotaId: 8,
        slotTimes: ['09:00'],
      },
    });
    repo.rescheduleAppointment.mockResolvedValue({ success: false, outcome: 'slot-past' });

    await expect(rescheduleAppointmentCommand('10', {}, 'tenant-1')).resolves.toEqual({
      success: false,
      errors: ['Selected Doctor slots cannot be in the past.'],
    });
  });

  it('should map a Procedure moved to a time slot that has ended to a past-slot error', async () => {
    validate.mockResolvedValue({
      success: true,
      data: {
        id: 10,
        tenantId: 'tenant-1',
        timeZone: 'Asia/Kolkata',
        previousDoctorId: null,
        bookingPath: 'PROCEDURE',
        rescheduleReason: 'Patient arrived early',
        slotDate: '2026-07-16',
        startTime: '09:00',
        endTime: '10:00',
      },
    });
    repo.rescheduleAppointment.mockResolvedValue({ success: false, outcome: 'slot-past' });

    await expect(rescheduleAppointmentCommand('10', {}, 'tenant-1')).resolves.toEqual({
      success: false,
      errors: ['Procedure time cannot be in the past.'],
    });
  });

  it('should rethrow unknown repository errors', async () => {
    const error = new Error('database unavailable');
    validate.mockResolvedValue({
      success: true,
      data: {
        id: 10,
        tenantId: 'tenant-1',
        timeZone: 'Asia/Kolkata',
        previousDoctorId: null,
        bookingPath: 'PROCEDURE',
        rescheduleReason: 'Patient requested a later time',
        slotDate: '2099-12-31',
        startTime: '11:00',
        endTime: '12:00',
      },
    });
    repo.rescheduleAppointment.mockRejectedValue(error);

    await expect(rescheduleAppointmentCommand('10', {}, 'tenant-1')).rejects.toThrow(error);
  });
});
