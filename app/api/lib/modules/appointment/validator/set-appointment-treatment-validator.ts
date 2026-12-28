import { StatusCodes } from 'http-status-codes';

import type { ValidationResult } from '@/app/api/lib/utils/types';
import { formatValidationErrors } from '@/app/api/lib/utils/utils';
import { doctorRepository } from '../../doctor/repository/doctor-repository';
import { patientTreatmentPlanRepository } from '../../patient-treatment-plan/repository/patient-treatment-plan-repository';
import { therapistRepository } from '../../therapist/repository/therapist-repository';
import { treatmentRepository } from '../../treatment/repository/treatment-repository';
import { hasAppointmentAdminAuthority } from '../appointment-doctor-scope';
import { appointmentRepository } from '../repository/appointment-repository';
import {
  appointmentIdSchema,
  appointmentTenantIdSchema,
  setAppointmentTreatmentSchema,
  type ValidatedSetAppointmentTreatmentData,
} from '../schemas/appointment-schema';
import { validateTreatmentBooking } from './treatment-booking-rules';

export const NOT_OWN_APPOINTMENT_ERROR =
  'Only the Doctor of this Appointment or a Tenant Admin can change its Treatment.';
export const TREATMENT_NOT_CHANGEABLE_ERROR =
  'Only Scheduled or Confirmed Appointments can have their Treatment changed.';

function conflict(error: string): ValidationResult<never> {
  return { success: false, errors: [error], status: StatusCodes.CONFLICT };
}

/**
 * Checks the signed-in user is the Doctor of the Appointment, or a Tenant Admin, and the Treatment
 * can be booked on it. A Procedure also needs a Session to deliver: the next free one of a current
 * Plan of the Treatment when the Patient has one, or else the first of a new Plan. Without a
 * Treatment, only the Notes for Therapist of the one already set change.
 */
export async function validateSetAppointmentTreatment(
  id: unknown,
  payload: unknown,
  userId: string,
  tenantId: unknown
): Promise<ValidationResult<ValidatedSetAppointmentTreatmentData>> {
  const idResult = appointmentIdSchema.safeParse(id);
  const tenantIdResult = appointmentTenantIdSchema.safeParse(tenantId);
  const payloadResult = setAppointmentTreatmentSchema.safeParse(payload);

  if (!idResult.success || !tenantIdResult.success || !payloadResult.success) {
    const errors: string[] = [];

    if (!idResult.success) errors.push(...formatValidationErrors(idResult.error));
    if (!tenantIdResult.success) errors.push(...formatValidationErrors(tenantIdResult.error));
    if (!payloadResult.success) errors.push(...formatValidationErrors(payloadResult.error));

    return { success: false, errors };
  }

  const validTenantId = tenantIdResult.data;
  const { treatmentId, totalSessions, notesForTherapist } = payloadResult.data;
  const [appointment, doctor, isAdmin] = await Promise.all([
    appointmentRepository.getAppointmentById(idResult.data, validTenantId),
    doctorRepository.findByUserId(validTenantId, userId),
    hasAppointmentAdminAuthority(userId, validTenantId),
  ]);

  if (!appointment) {
    return {
      success: false,
      status: StatusCodes.NOT_FOUND,
      errors: [`Appointment ${idResult.data} was not found.`],
    };
  }

  if (!isAdmin && (!doctor?.isActive || appointment.doctor?.id !== doctor.id)) {
    return { success: false, status: StatusCodes.FORBIDDEN, errors: [NOT_OWN_APPOINTMENT_ERROR] };
  }

  const { category } = appointment.appointmentStatus;

  if (category !== 'scheduled' && category !== 'confirmed') {
    return conflict(TREATMENT_NOT_CHANGEABLE_ERROR);
  }

  const data = {
    doctorId: isAdmin ? undefined : doctor?.id,
    id: idResult.data,
    tenantId: validTenantId,
    bookingPath: appointment.bookingPath,
    ...(notesForTherapist === undefined ? {} : { notesForTherapist }),
  };

  if (treatmentId === undefined) {
    return appointment.treatment
      ? { success: true, data }
      : { success: false, errors: ['Treatment ID is required when the Appointment has none.'] };
  }

  const treatment = await treatmentRepository.getTreatmentById(treatmentId, validTenantId);

  if (!treatment) return conflict(`Treatment ${treatmentId} is Invalid.`);

  if (appointment.treatment?.id === treatmentId) {
    return {
      success: false,
      errors: [`${treatment.name} is already this Appointment's Treatment.`],
    };
  }

  if (appointment.bookingPath === 'CONSULTATION') {
    return totalSessions === undefined
      ? { success: true, data: { ...data, treatmentId } }
      : { success: false, errors: ['Total Sessions applies only to a Procedure Appointment.'] };
  }

  const plans = await patientTreatmentPlanRepository.getCurrentByPatientId(
    appointment.patient.id,
    validTenantId
  );
  const [bookable] = plans
    .filter((plan) => plan.treatmentId === treatmentId)
    .flatMap((plan) => plan.sessions)
    .filter((session) => session.isBookable);

  let requiredTherapistSkillId: number | null;
  let booking: Pick<ValidatedSetAppointmentTreatmentData, 'planSession' | 'totalSessions'>;

  if (bookable) {
    const template =
      bookable.treatmentSessionId === null
        ? undefined
        : await treatmentRepository.getTreatmentSessionById(
            bookable.treatmentSessionId,
            validTenantId
          );
    requiredTherapistSkillId = template?.therapistSkillId ?? treatment.therapistSkillId ?? null;
    booking = {
      planSession: { planId: bookable.patientTreatmentPlanId, sessionId: bookable.id },
    };
  } else {
    const rules = validateTreatmentBooking(treatment, totalSessions);

    if (!rules.success) return rules;

    requiredTherapistSkillId = rules.data.requiredTherapistSkillId;
    booking = { totalSessions: rules.data.totalSessions };
  }

  if (requiredTherapistSkillId !== null && appointment.therapist) {
    const therapist = await therapistRepository.getTherapistById(
      appointment.therapist.id,
      validTenantId
    );

    if (!therapist?.skills.some((skill) => skill.id === requiredTherapistSkillId)) {
      return conflict(
        `Therapist ${appointment.therapist.name} does not have the Therapist Skill ${treatment.name} requires.`
      );
    }
  }

  return { success: true, data: { ...data, treatmentId, ...booking } };
}
