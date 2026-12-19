import { StatusCodes } from 'http-status-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { appointmentModeRepository } from '../../appointment-mode/repository/appointment-mode-repository';
import { appointmentReasonRepository } from '../../appointment-reason/repository/appointment-reason-repository';
import { appointmentTypeRepository } from '../../appointment-type/repository/appointment-type-repository';
import { doctorRepository } from '../../doctor/repository/doctor-repository';
import { roomRepository } from '../../room/repository/room-repository';
import { appointmentRepository } from '../repository/appointment-repository';
import { validateUpdateAppointment } from './update-appointment-validator';

vi.mock('../repository/appointment-repository', () => ({
  appointmentRepository: { getAppointmentById: vi.fn() },
}));
vi.mock('../../appointment-mode/repository/appointment-mode-repository', () => ({
  appointmentModeRepository: { getAppointmentModeById: vi.fn() },
}));
vi.mock('../../appointment-type/repository/appointment-type-repository', () => ({
  appointmentTypeRepository: { getAppointmentTypeById: vi.fn() },
}));
vi.mock('../../appointment-reason/repository/appointment-reason-repository', () => ({
  appointmentReasonRepository: { getAppointmentReasonById: vi.fn() },
}));
vi.mock('../../doctor/repository/doctor-repository', () => ({
  doctorRepository: { getDoctorById: vi.fn() },
}));
vi.mock('../../room/repository/room-repository', () => ({
  roomRepository: { getRoomById: vi.fn() },
}));

const appointmentRepo = vi.mocked(appointmentRepository);
const modeRepo = vi.mocked(appointmentModeRepository);
const typeRepo = vi.mocked(appointmentTypeRepository);
const reasonRepo = vi.mocked(appointmentReasonRepository);
const doctorRepo = vi.mocked(doctorRepository);
const roomRepo = vi.mocked(roomRepository);

const consultation = {
  id: 12,
  bookingPath: 'CONSULTATION',
  appointmentMode: { id: 1 },
  appointmentType: { id: 2 },
  appointmentReason: { id: 3 },
  appointmentStatus: { category: 'scheduled' },
};
const procedure = {
  id: 12,
  roomId: 4,
  doctor: { id: 5 },
  bookingPath: 'PROCEDURE',
  appointmentStatus: { category: 'confirmed' },
};
const consultationPayload = {
  bookingPath: 'CONSULTATION',
  appointmentModeId: 1,
  appointmentTypeId: 2,
  appointmentReasonId: 3,
  remarks: 'Bring reports',
};
const procedurePayload = { bookingPath: 'PROCEDURE', roomId: 4, doctorId: 5 };

describe('Update Appointment validator', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    appointmentRepo.getAppointmentById.mockResolvedValue(consultation as never);
    modeRepo.getAppointmentModeById.mockResolvedValue({ id: 10 } as never);
    typeRepo.getAppointmentTypeById.mockResolvedValue({ id: 20 } as never);
    reasonRepo.getAppointmentReasonById.mockResolvedValue({ id: 30 } as never);
    doctorRepo.getDoctorById.mockResolvedValue({ id: 50, isActive: true } as never);
    roomRepo.getRoomById.mockResolvedValue({ id: 40, status: 'AVAILABLE' } as never);
  });

  it('should validate changed Consultation details against the active Tenant', async () => {
    await expect(
      validateUpdateAppointment(
        '12',
        {
          ...consultationPayload,
          appointmentModeId: 10,
          appointmentTypeId: 20,
          appointmentReasonId: 30,
        },
        'tenant-1'
      )
    ).resolves.toEqual({
      success: true,
      data: {
        id: 12,
        tenantId: 'tenant-1',
        bookingPath: 'CONSULTATION',
        appointmentModeId: 10,
        appointmentTypeId: 20,
        appointmentReasonId: 30,
        remarks: 'Bring reports',
      },
    });
    expect(modeRepo.getAppointmentModeById).toHaveBeenCalledWith(10, 'tenant-1');
    expect(typeRepo.getAppointmentTypeById).toHaveBeenCalledWith(20, 'tenant-1');
    expect(reasonRepo.getAppointmentReasonById).toHaveBeenCalledWith(30, 'tenant-1');
  });

  it('should not recheck references the edit leaves unchanged', async () => {
    modeRepo.getAppointmentModeById.mockResolvedValue(undefined);

    await expect(
      validateUpdateAppointment('12', consultationPayload, 'tenant-1')
    ).resolves.toMatchObject({ success: true });
    expect(modeRepo.getAppointmentModeById).not.toHaveBeenCalled();
    expect(typeRepo.getAppointmentTypeById).not.toHaveBeenCalled();
    expect(reasonRepo.getAppointmentReasonById).not.toHaveBeenCalled();
  });

  it('should report every changed Consultation reference that is missing', async () => {
    modeRepo.getAppointmentModeById.mockResolvedValue(undefined);
    typeRepo.getAppointmentTypeById.mockResolvedValue(undefined);
    reasonRepo.getAppointmentReasonById.mockResolvedValue(undefined);

    await expect(
      validateUpdateAppointment(
        '12',
        {
          ...consultationPayload,
          appointmentModeId: 10,
          appointmentTypeId: 20,
          appointmentReasonId: 30,
        },
        'tenant-1'
      )
    ).resolves.toEqual({
      success: false,
      status: StatusCodes.CONFLICT,
      errors: [
        'Appointment mode 10 is Invalid.',
        'Appointment type 20 is Invalid.',
        'Appointment reason 30 is Invalid.',
      ],
    });
  });

  it('should stop before repositories when the request contract is invalid', async () => {
    await expect(validateUpdateAppointment('bad', {}, ' ')).resolves.toMatchObject({
      success: false,
    });
    expect(appointmentRepo.getAppointmentById).not.toHaveBeenCalled();
  });

  it('should reject a missing or cross-Tenant Appointment', async () => {
    appointmentRepo.getAppointmentById.mockResolvedValue(undefined);

    await expect(validateUpdateAppointment('12', consultationPayload, 'tenant-2')).resolves.toEqual(
      {
        success: false,
        status: StatusCodes.NOT_FOUND,
        errors: ['Appointment 12 was not found.'],
      }
    );
  });

  it.each(['checked_in', 'completed', 'cancelled', 'no_show'])(
    'should reject editing a %s Appointment',
    async (category) => {
      appointmentRepo.getAppointmentById.mockResolvedValue({
        ...consultation,
        appointmentStatus: { category },
      } as never);

      await expect(
        validateUpdateAppointment('12', consultationPayload, 'tenant-1')
      ).resolves.toEqual({
        success: false,
        status: StatusCodes.CONFLICT,
        errors: ['Only Scheduled or Confirmed Appointments can be edited.'],
      });
    }
  );

  it('should reject changing the Booking Path', async () => {
    await expect(validateUpdateAppointment('12', procedurePayload, 'tenant-1')).resolves.toEqual({
      success: false,
      status: StatusCodes.CONFLICT,
      errors: ['Appointment Booking Path cannot be changed when editing.'],
    });
  });

  it('should keep an unchanged Procedure Room and Doctor without rechecking them', async () => {
    appointmentRepo.getAppointmentById.mockResolvedValue(procedure as never);

    await expect(
      validateUpdateAppointment('12', procedurePayload, 'tenant-1')
    ).resolves.toMatchObject({ success: true, data: { roomId: 4, doctorId: 5 } });
    expect(roomRepo.getRoomById).not.toHaveBeenCalled();
    expect(doctorRepo.getDoctorById).not.toHaveBeenCalled();
  });

  it('should allow removing the Doctor from a Procedure', async () => {
    appointmentRepo.getAppointmentById.mockResolvedValue(procedure as never);

    await expect(
      validateUpdateAppointment('12', { ...procedurePayload, doctorId: null }, 'tenant-1')
    ).resolves.toMatchObject({ success: true, data: { doctorId: null } });
    expect(doctorRepo.getDoctorById).not.toHaveBeenCalled();
  });

  it('should reject an inactive Doctor and an unavailable Room', async () => {
    appointmentRepo.getAppointmentById.mockResolvedValue(procedure as never);
    doctorRepo.getDoctorById.mockResolvedValue({ id: 50, isActive: false } as never);
    roomRepo.getRoomById.mockResolvedValue({ id: 40, status: 'MAINTENANCE' } as never);

    await expect(
      validateUpdateAppointment(
        '12',
        { bookingPath: 'PROCEDURE', roomId: 40, doctorId: 50 },
        'tenant-1'
      )
    ).resolves.toEqual({
      success: false,
      status: StatusCodes.CONFLICT,
      errors: [
        'Doctor 50 is inactive and cannot be assigned to an Appointment.',
        'Room 40 is not available for an Appointment.',
      ],
    });
  });

  it('should reject a missing or cross-Tenant Doctor and Room', async () => {
    appointmentRepo.getAppointmentById.mockResolvedValue(procedure as never);
    doctorRepo.getDoctorById.mockResolvedValue(undefined);
    roomRepo.getRoomById.mockResolvedValue(undefined);

    await expect(
      validateUpdateAppointment(
        '12',
        { bookingPath: 'PROCEDURE', roomId: 40, doctorId: 50 },
        'tenant-1'
      )
    ).resolves.toEqual({
      success: false,
      status: StatusCodes.CONFLICT,
      errors: ['Doctor 50 is Invalid.', 'Room 40 is Invalid.'],
    });
  });
});
