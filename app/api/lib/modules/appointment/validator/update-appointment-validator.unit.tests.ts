import { StatusCodes } from 'http-status-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { appointmentReasonRepository } from '../../appointment-reason/repository/appointment-reason-repository';
import { appointmentTypeRepository } from '../../appointment-type/repository/appointment-type-repository';
import { doctorRepository } from '../../doctor/repository/doctor-repository';
import { roomRepository } from '../../room/repository/room-repository';
import { tenantRepository } from '../../tenant/repository/tenant-repository';
import { therapistRepository } from '../../therapist/repository/therapist-repository';
import { treatmentRepository } from '../../treatment/repository/treatment-repository';
import {
  isAppointmentInDoctorScope,
  resolveAppointmentDoctorScope,
} from '../appointment-doctor-scope';
import { appointmentRepository } from '../repository/appointment-repository';
import { validateUpdateAppointment } from './update-appointment-validator';

vi.mock('../../appointment-reason/repository/appointment-reason-repository', () => ({
  appointmentReasonRepository: { getAppointmentReasonById: vi.fn() },
}));
vi.mock('../../appointment-type/repository/appointment-type-repository', () => ({
  appointmentTypeRepository: { getAppointmentTypeById: vi.fn() },
}));
vi.mock('../../doctor/repository/doctor-repository', () => ({
  doctorRepository: { getDoctorById: vi.fn() },
}));
vi.mock('../../room/repository/room-repository', () => ({
  roomRepository: { getRoomById: vi.fn() },
}));
vi.mock('../../tenant/repository/tenant-repository', () => ({
  tenantRepository: { getTenantById: vi.fn() },
}));
vi.mock('../../therapist/repository/therapist-repository', () => ({
  therapistRepository: { getTherapistById: vi.fn() },
}));
vi.mock('../../treatment/repository/treatment-repository', () => ({
  treatmentRepository: { getTreatmentById: vi.fn(), getTreatmentSessionById: vi.fn() },
}));
vi.mock('../appointment-doctor-scope', () => ({
  isAppointmentInDoctorScope: vi.fn(),
  resolveAppointmentDoctorScope: vi.fn(),
}));
vi.mock('../repository/appointment-repository', () => ({
  appointmentRepository: { getAppointmentById: vi.fn() },
}));

const appointments = vi.mocked(appointmentRepository);
const reasons = vi.mocked(appointmentReasonRepository);
const types = vi.mocked(appointmentTypeRepository);
const doctors = vi.mocked(doctorRepository);
const rooms = vi.mocked(roomRepository);
const therapists = vi.mocked(therapistRepository);
const treatments = vi.mocked(treatmentRepository);

const consultation = {
  id: 10,
  roomId: null,
  therapist: null,
  treatment: null,
  treatmentSession: null,
  doctor: { id: 3 },
  bookingPath: 'CONSULTATION',
  appointmentType: { id: 1 },
  appointmentReason: { id: 2 },
  appointmentStatus: { category: 'scheduled' },
};
const procedure = {
  ...consultation,
  roomId: 6,
  therapist: { id: 8 },
  treatment: { id: 40 },
  treatmentSession: { id: 50 },
  bookingPath: 'PROCEDURE',
  appointmentType: null,
  appointmentReason: null,
};
const base = { id: 10, tenantId: 'tenant-1', timeZone: 'Asia/Kolkata' };

function validate(payload: unknown, canReassignTherapist = true) {
  return validateUpdateAppointment(
    '10',
    payload,
    { userId: 'user-1', canReassignTherapist },
    'tenant-1'
  );
}

function refusal(status: number, error: string) {
  return { success: false, status, errors: [error] };
}

describe('validateUpdateAppointment', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(resolveAppointmentDoctorScope).mockResolvedValue({ restricted: false });
    vi.mocked(isAppointmentInDoctorScope).mockResolvedValue(true);
    vi.mocked(tenantRepository.getTenantById).mockResolvedValue({
      timeZone: 'Asia/Kolkata',
    } as never);
    appointments.getAppointmentById.mockResolvedValue(consultation as never);
    types.getAppointmentTypeById.mockResolvedValue({ id: 11 } as never);
    reasons.getAppointmentReasonById.mockResolvedValue({ id: 12 } as never);
    doctors.getDoctorById.mockResolvedValue({ id: 4, isActive: true } as never);
    rooms.getRoomById.mockResolvedValue({ id: 7, status: 'AVAILABLE' } as never);
    therapists.getTherapistById.mockResolvedValue({ isActive: true, skills: [{ id: 5 }] } as never);
    treatments.getTreatmentById.mockResolvedValue({ therapistSkillId: 5 } as never);
    treatments.getTreatmentSessionById.mockResolvedValue({ therapistSkillId: null } as never);
  });

  it('should not read anything when the request is malformed', async () => {
    expect(await validate({})).toEqual({
      success: false,
      errors: ['At least one field is required'],
    });
    expect(await validate({ slotDate: '31-12-2099' })).toMatchObject({ success: false });
    expect(appointments.getAppointmentById).not.toHaveBeenCalled();
  });

  it.each(['absent', 'out of scope'])('should not find an Appointment that is %s', async (why) => {
    if (why === 'absent') appointments.getAppointmentById.mockResolvedValue(undefined);
    else vi.mocked(isAppointmentInDoctorScope).mockResolvedValue(false);

    expect(await validate({ remarks: 'Note' })).toEqual(
      refusal(StatusCodes.NOT_FOUND, 'Appointment 10 was not found.')
    );
    expect(resolveAppointmentDoctorScope).toHaveBeenCalledWith('user-1', 'tenant-1');
  });

  it.each(['checked_in', 'completed', 'cancelled', 'no_show'])(
    'should refuse a %s Appointment',
    async (category) => {
      appointments.getAppointmentById.mockResolvedValue({
        ...consultation,
        appointmentStatus: { category },
      } as never);

      expect(await validate({ remarks: 'Note' })).toEqual(
        refusal(StatusCodes.CONFLICT, 'Only Scheduled or Confirmed Appointments can be edited.')
      );
    }
  );

  it('should accept new Consultation details', async () => {
    const changes = { appointmentTypeId: 11, appointmentReasonId: 12, remarks: 'Bring reports' };

    expect(await validate(changes)).toEqual({ success: true, data: { ...base, ...changes } });
  });

  it('should report every invalid Consultation reference', async () => {
    types.getAppointmentTypeById.mockResolvedValue(undefined);
    reasons.getAppointmentReasonById.mockResolvedValue(undefined);

    expect(await validate({ appointmentTypeId: 11, appointmentReasonId: 12 })).toEqual({
      success: false,
      status: StatusCodes.CONFLICT,
      errors: ['Appointment type 11 is Invalid.', 'Appointment reason 12 is Invalid.'],
    });
  });

  it('should not check references that stay the same', async () => {
    expect(await validate({ appointmentTypeId: 1, appointmentReasonId: 2 })).toMatchObject({
      success: true,
    });
    appointments.getAppointmentById.mockResolvedValue(procedure as never);
    expect(await validate({ roomId: 6, doctorId: 3, therapistId: 8 }, false)).toMatchObject({
      success: true,
    });

    expect(types.getAppointmentTypeById).not.toHaveBeenCalled();
    expect(rooms.getRoomById).not.toHaveBeenCalled();
    expect(doctors.getDoctorById).not.toHaveBeenCalled();
    expect(therapists.getTherapistById).not.toHaveBeenCalled();
  });

  it('should refuse the details of the other Booking Path', async () => {
    expect(await validate({ roomId: 7 })).toEqual({
      success: false,
      errors: ['Doctor, Room and Therapist can be edited only on a Procedure Appointment.'],
    });
    appointments.getAppointmentById.mockResolvedValue(procedure as never);
    expect(await validate({ appointmentTypeId: 11 })).toEqual({
      success: false,
      errors: ['Appointment type and reason apply only to a Consultation Appointment.'],
    });
  });

  describe('for a Procedure', () => {
    beforeEach(() => {
      appointments.getAppointmentById.mockResolvedValue(procedure as never);
    });

    it('should accept a new Doctor, Room and Therapist, or no Doctor', async () => {
      const changes = { doctorId: 4, roomId: 7, therapistId: 9 };

      expect(await validate(changes)).toEqual({ success: true, data: { ...base, ...changes } });
      expect(await validate({ doctorId: null })).toEqual({
        success: true,
        data: { ...base, doctorId: null },
      });
    });

    it('should need the reassignment Permission only to change the Therapist', async () => {
      expect(await validate({ therapistId: 9 }, false)).toEqual(
        refusal(
          StatusCodes.FORBIDDEN,
          'You do not have permission to change the Therapist of an Appointment.'
        )
      );
      expect(await validate({ roomId: 7 }, false)).toMatchObject({ success: true });
    });

    it('should refuse resources that are gone', async () => {
      doctors.getDoctorById.mockResolvedValue(undefined);
      rooms.getRoomById.mockResolvedValue(undefined);
      therapists.getTherapistById.mockResolvedValue(undefined);

      expect(await validate({ doctorId: 4, roomId: 7, therapistId: 9 })).toEqual({
        success: false,
        status: StatusCodes.CONFLICT,
        errors: ['Doctor 4 is Invalid.', 'Room 7 is Invalid.', 'Therapist 9 is Invalid.'],
      });
    });

    it('should refuse resources that cannot be assigned', async () => {
      doctors.getDoctorById.mockResolvedValue({ isActive: false } as never);
      rooms.getRoomById.mockResolvedValue({ status: 'MAINTENANCE' } as never);
      therapists.getTherapistById.mockResolvedValue({ isActive: false } as never);

      expect(await validate({ doctorId: 4, roomId: 7, therapistId: 9 })).toEqual({
        success: false,
        status: StatusCodes.CONFLICT,
        errors: [
          'Doctor 4 is inactive and cannot be assigned to an Appointment.',
          'Room 7 is not available for an Appointment.',
          'Therapist 9 is inactive and cannot be assigned to an Appointment.',
        ],
      });
    });

    it("should ask for the Session's Therapist Skill before the Treatment's", async () => {
      treatments.getTreatmentSessionById.mockResolvedValue({ therapistSkillId: 99 } as never);

      expect(await validate({ therapistId: 9 })).toEqual(
        refusal(StatusCodes.CONFLICT, 'Therapist 9 does not have the required Therapist Skill.')
      );
    });
  });
});
