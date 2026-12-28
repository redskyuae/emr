import { StatusCodes } from 'http-status-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { doctorRepository } from '../../doctor/repository/doctor-repository';
import { patientTreatmentPlanRepository } from '../../patient-treatment-plan/repository/patient-treatment-plan-repository';
import { therapistRepository } from '../../therapist/repository/therapist-repository';
import { treatmentRepository } from '../../treatment/repository/treatment-repository';
import { hasAppointmentAdminAuthority } from '../appointment-doctor-scope';
import { appointmentRepository } from '../repository/appointment-repository';
import { validateSetAppointmentTreatment } from './set-appointment-treatment-validator';

vi.mock('../../doctor/repository/doctor-repository', () => ({
  doctorRepository: { findByUserId: vi.fn() },
}));
vi.mock('../../patient-treatment-plan/repository/patient-treatment-plan-repository', () => ({
  patientTreatmentPlanRepository: { getCurrentByPatientId: vi.fn() },
}));
vi.mock('../../therapist/repository/therapist-repository', () => ({
  therapistRepository: { getTherapistById: vi.fn() },
}));
vi.mock('../../treatment/repository/treatment-repository', () => ({
  treatmentRepository: { getTreatmentById: vi.fn(), getTreatmentSessionById: vi.fn() },
}));
vi.mock('../appointment-doctor-scope', () => ({ hasAppointmentAdminAuthority: vi.fn() }));
vi.mock('../repository/appointment-repository', () => ({
  appointmentRepository: { getAppointmentById: vi.fn() },
}));

const appointments = vi.mocked(appointmentRepository);
const doctors = vi.mocked(doctorRepository);
const plans = vi.mocked(patientTreatmentPlanRepository);
const therapists = vi.mocked(therapistRepository);
const treatments = vi.mocked(treatmentRepository);

const consultation = {
  id: 10,
  treatment: null,
  therapist: null,
  patient: { id: 7 },
  bookingPath: 'CONSULTATION',
  doctor: { id: 3, name: 'Dr Kumar' },
  appointmentStatus: { category: 'scheduled' },
};
const procedure = {
  ...consultation,
  bookingPath: 'PROCEDURE',
  treatment: { id: 40, name: 'Abhyanga', code: 'ABH' },
  therapist: { id: 8, name: 'Leela Krishnan' },
};
const shirodhara = {
  id: 41,
  name: 'Shirodhara',
  therapistSkillId: 5,
  defaultTotalSessions: 7,
  sessionStructure: 'REPEATABLE',
  sessions: [{ sessionNumber: 1, therapistSkillId: null }],
};
const base = { id: 10, doctorId: 3, tenantId: 'tenant-1', treatmentId: 41 };

function validate(payload: unknown = { treatmentId: 41 }) {
  return validateSetAppointmentTreatment('10', payload, 'user-1', 'tenant-1');
}

describe('validateSetAppointmentTreatment', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(hasAppointmentAdminAuthority).mockResolvedValue(false);
    appointments.getAppointmentById.mockResolvedValue(consultation as never);
    doctors.findByUserId.mockResolvedValue({ id: 3, isActive: true } as never);
    treatments.getTreatmentById.mockResolvedValue(shirodhara as never);
    plans.getCurrentByPatientId.mockResolvedValue([]);
    therapists.getTherapistById.mockResolvedValue({ skills: [{ id: 5 }] } as never);
  });

  it('should not read anything when the request is malformed', async () => {
    expect(await validate({ treatmentId: 0 })).toMatchObject({ success: false });
    expect(await validate({ treatmentId: 41, doctorId: 3 })).toMatchObject({ success: false });
    expect(appointments.getAppointmentById).not.toHaveBeenCalled();
    expect(doctors.findByUserId).not.toHaveBeenCalled();
  });

  it('should return not found for an Appointment outside the Tenant', async () => {
    appointments.getAppointmentById.mockResolvedValue(undefined);

    expect(await validate()).toEqual({
      success: false,
      status: StatusCodes.NOT_FOUND,
      errors: ['Appointment 10 was not found.'],
    });
  });

  it.each([
    ['another Doctor', { id: 4, isActive: true }],
    ['an inactive Doctor', { id: 3, isActive: false }],
    ['a user who is not a Doctor', undefined],
  ])('should refuse %s', async (_who, doctor) => {
    doctors.findByUserId.mockResolvedValue(doctor as never);

    expect(await validate()).toEqual({
      success: false,
      status: StatusCodes.FORBIDDEN,
      errors: ['Only the Doctor of this Appointment or a Tenant Admin can change its Treatment.'],
    });
    expect(treatments.getTreatmentById).not.toHaveBeenCalled();
  });

  it.each([
    ["another Doctor's Appointment", consultation],
    ['an Appointment without a Doctor', { ...consultation, doctor: null }],
  ])('should let a Tenant Admin who is not a Doctor change %s', async (_which, appointment) => {
    vi.mocked(hasAppointmentAdminAuthority).mockResolvedValue(true);
    doctors.findByUserId.mockResolvedValue(undefined);
    appointments.getAppointmentById.mockResolvedValue(appointment as never);

    expect(await validate()).toEqual({
      success: true,
      data: { ...base, doctorId: undefined, bookingPath: 'CONSULTATION' },
    });
    expect(hasAppointmentAdminAuthority).toHaveBeenCalledWith('user-1', 'tenant-1');
  });

  it('should refuse an Appointment that is already checked in', async () => {
    appointments.getAppointmentById.mockResolvedValue({
      ...consultation,
      appointmentStatus: { category: 'checked_in' },
    } as never);

    expect(await validate()).toMatchObject({
      status: StatusCodes.CONFLICT,
      errors: ['Only Scheduled or Confirmed Appointments can have their Treatment changed.'],
    });
  });

  it('should refuse a Treatment the Tenant does not have, or the one already set', async () => {
    treatments.getTreatmentById.mockResolvedValueOnce(undefined);
    expect(await validate()).toMatchObject({
      status: StatusCodes.CONFLICT,
      errors: ['Treatment 41 is Invalid.'],
    });

    appointments.getAppointmentById.mockResolvedValue({
      ...consultation,
      treatment: { id: 41, name: 'Shirodhara', code: 'SHI' },
    } as never);
    expect(await validate()).toEqual({
      success: false,
      errors: ["Shirodhara is already this Appointment's Treatment."],
    });
  });

  it('should add a Treatment to a Consultation without looking for a Plan', async () => {
    expect(await validate()).toEqual({
      success: true,
      data: { ...base, bookingPath: 'CONSULTATION' },
    });
    expect(plans.getCurrentByPatientId).not.toHaveBeenCalled();
  });

  it('should pass the Notes for Therapist on with a new Treatment', async () => {
    const notes = { notesForTherapist: 'Warm oil only' };

    expect(await validate({ treatmentId: 41, ...notes })).toEqual({
      success: true,
      data: { ...base, ...notes, bookingPath: 'CONSULTATION' },
    });
    appointments.getAppointmentById.mockResolvedValue(procedure as never);
    expect(await validate({ treatmentId: 41, ...notes })).toEqual({
      success: true,
      data: { ...base, ...notes, bookingPath: 'PROCEDURE', totalSessions: 7 },
    });
  });

  it('should change only the Notes for Therapist when no Treatment is given', async () => {
    appointments.getAppointmentById.mockResolvedValue(procedure as never);

    expect(await validate({ notesForTherapist: '' })).toEqual({
      success: true,
      data: {
        id: 10,
        doctorId: 3,
        tenantId: 'tenant-1',
        notesForTherapist: null,
        bookingPath: 'PROCEDURE',
      },
    });
    expect(treatments.getTreatmentById).not.toHaveBeenCalled();
    expect(plans.getCurrentByPatientId).not.toHaveBeenCalled();
  });

  it('should refuse notes from another Doctor, or without any Treatment', async () => {
    expect(await validate({ notesForTherapist: 'Warm oil' })).toEqual({
      success: false,
      errors: ['Treatment ID is required when the Appointment has none.'],
    });

    appointments.getAppointmentById.mockResolvedValue(procedure as never);
    doctors.findByUserId.mockResolvedValue({ id: 4, isActive: true } as never);
    expect(await validate({ notesForTherapist: 'Warm oil' })).toMatchObject({
      status: StatusCodes.FORBIDDEN,
    });
  });

  it('should refuse Total Sessions for a Consultation', async () => {
    expect(await validate({ treatmentId: 41, totalSessions: 3 })).toEqual({
      success: false,
      errors: ['Total Sessions applies only to a Procedure Appointment.'],
    });
  });

  it('should start a new Plan for a Procedure when the Patient has none of the Treatment', async () => {
    appointments.getAppointmentById.mockResolvedValue(procedure as never);

    expect(await validate()).toEqual({
      success: true,
      data: { ...base, bookingPath: 'PROCEDURE', totalSessions: 7 },
    });
    expect(plans.getCurrentByPatientId).toHaveBeenCalledWith(7, 'tenant-1');
  });

  it('should book the next free Session of a current Plan of the Treatment', async () => {
    appointments.getAppointmentById.mockResolvedValue(procedure as never);
    plans.getCurrentByPatientId.mockResolvedValue([
      { treatmentId: 40, sessions: [{ id: 1, isBookable: true }] },
      {
        treatmentId: 41,
        sessions: [
          { id: 2, isBookable: false },
          { id: 3, isBookable: true, patientTreatmentPlanId: 90, treatmentSessionId: null },
        ],
      },
    ] as never);

    expect(await validate()).toEqual({
      success: true,
      data: {
        ...base,
        bookingPath: 'PROCEDURE',
        planSession: { planId: 90, sessionId: 3 },
      },
    });
  });

  it('should refuse a Treatment the booked Therapist has no skill for', async () => {
    appointments.getAppointmentById.mockResolvedValue(procedure as never);
    therapists.getTherapistById.mockResolvedValue({ skills: [{ id: 6 }] } as never);

    expect(await validate()).toMatchObject({
      status: StatusCodes.CONFLICT,
      errors: ['Therapist Leela Krishnan does not have the Therapist Skill Shirodhara requires.'],
    });
  });
});
