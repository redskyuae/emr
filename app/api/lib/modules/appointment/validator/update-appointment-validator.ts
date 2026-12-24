import { StatusCodes } from 'http-status-codes';

import type { ValidationResult } from '@/app/api/lib/utils/types';
import { formatValidationErrors } from '@/app/api/lib/utils/utils';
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
import {
  appointmentIdSchema,
  appointmentTenantIdSchema,
  updateAppointmentSchema,
  type Appointment,
  type UpdateAppointmentInput,
  type ValidatedUpdateAppointmentData,
} from '../schemas/appointment-schema';

/** The signed-in user, and whether they hold `appointment:reassign-therapist`. */
export type AppointmentEditor = { userId: string; canReassignTherapist: boolean };

export const APPOINTMENT_NOT_EDITABLE_ERROR =
  'Only Scheduled or Confirmed Appointments can be edited.';
const THERAPIST_REASSIGNMENT_FORBIDDEN_ERROR =
  'You do not have permission to change the Therapist of an Appointment.';

function conflict(errors: string[]): ValidationResult<never> {
  return { success: false, errors, status: StatusCodes.CONFLICT };
}

/** A reference is checked only when it changes, so one retired since the booking may stay. */
async function consultationReferenceErrors(
  { appointmentTypeId, appointmentReasonId }: UpdateAppointmentInput,
  appointment: Appointment,
  tenantId: string
) {
  const [type, reason] = await Promise.all([
    appointmentTypeId === undefined || appointmentTypeId === appointment.appointmentType?.id
      ? true
      : appointmentTypeRepository.getAppointmentTypeById(appointmentTypeId, tenantId),
    appointmentReasonId === undefined || appointmentReasonId === appointment.appointmentReason?.id
      ? true
      : appointmentReasonRepository.getAppointmentReasonById(appointmentReasonId, tenantId),
  ]);

  return [
    ...(type ? [] : [`Appointment type ${appointmentTypeId} is Invalid.`]),
    ...(reason ? [] : [`Appointment reason ${appointmentReasonId} is Invalid.`]),
  ];
}

async function requiredTherapistSkillId(appointment: Appointment, tenantId: string) {
  const [treatment, session] = await Promise.all([
    appointment.treatment
      ? treatmentRepository.getTreatmentById(appointment.treatment.id, tenantId)
      : undefined,
    appointment.treatmentSession
      ? treatmentRepository.getTreatmentSessionById(appointment.treatmentSession.id, tenantId)
      : undefined,
  ]);

  return session?.therapistSkillId ?? treatment?.therapistSkillId ?? null;
}

async function procedureReferenceErrors(
  { roomId, doctorId, therapistId }: UpdateAppointmentInput,
  appointment: Appointment,
  tenantId: string
) {
  const errors: string[] = [];

  if (doctorId != null && doctorId !== appointment.doctor?.id) {
    const doctor = await doctorRepository.getDoctorById(doctorId, tenantId);

    if (!doctor) errors.push(`Doctor ${doctorId} is Invalid.`);
    else if (!doctor.isActive) {
      errors.push(`Doctor ${doctorId} is inactive and cannot be assigned to an Appointment.`);
    }
  }

  if (roomId !== undefined && roomId !== appointment.roomId) {
    const room = await roomRepository.getRoomById(roomId, tenantId);

    if (!room) errors.push(`Room ${roomId} is Invalid.`);
    else if (room.status !== 'AVAILABLE') {
      errors.push(`Room ${roomId} is not available for an Appointment.`);
    }
  }

  if (therapistId !== undefined && therapistId !== appointment.therapist?.id) {
    const [therapist, skillId] = await Promise.all([
      therapistRepository.getTherapistById(therapistId, tenantId),
      requiredTherapistSkillId(appointment, tenantId),
    ]);

    if (!therapist) errors.push(`Therapist ${therapistId} is Invalid.`);
    else if (!therapist.isActive) {
      errors.push(`Therapist ${therapistId} is inactive and cannot be assigned to an Appointment.`);
    } else if (skillId !== null && !therapist.skills.some((skill) => skill.id === skillId)) {
      errors.push(`Therapist ${therapistId} does not have the required Therapist Skill.`);
    }
  }

  return errors;
}

export async function validateUpdateAppointment(
  id: unknown,
  payload: unknown,
  editor: AppointmentEditor,
  tenantId: unknown
): Promise<ValidationResult<ValidatedUpdateAppointmentData>> {
  const idResult = appointmentIdSchema.safeParse(id);
  const tenantIdResult = appointmentTenantIdSchema.safeParse(tenantId);
  const payloadResult = updateAppointmentSchema.safeParse(payload);

  if (!idResult.success || !tenantIdResult.success || !payloadResult.success) {
    return {
      success: false,
      errors: [
        ...(idResult.success ? [] : formatValidationErrors(idResult.error)),
        ...(tenantIdResult.success ? [] : formatValidationErrors(tenantIdResult.error)),
        ...(payloadResult.success ? [] : formatValidationErrors(payloadResult.error)),
      ],
    };
  }

  const validTenantId = tenantIdResult.data;
  const changes = payloadResult.data;
  const [appointment, scope, tenant] = await Promise.all([
    appointmentRepository.getAppointmentById(idResult.data, validTenantId),
    resolveAppointmentDoctorScope(editor.userId, validTenantId),
    tenantRepository.getTenantById(validTenantId),
  ]);

  // Out of the Doctor's scope reads the same as absent, as it does for every Appointment read.
  if (!appointment || !(await isAppointmentInDoctorScope(appointment, validTenantId, scope))) {
    return {
      success: false,
      status: StatusCodes.NOT_FOUND,
      errors: [`Appointment ${idResult.data} was not found.`],
    };
  }

  if (!tenant) return conflict(['Tenant not found']);

  const { category } = appointment.appointmentStatus;

  if (category !== 'scheduled' && category !== 'confirmed') {
    return conflict([APPOINTMENT_NOT_EDITABLE_ERROR]);
  }

  const isProcedure = appointment.bookingPath === 'PROCEDURE';

  if (
    isProcedure &&
    (changes.appointmentTypeId !== undefined || changes.appointmentReasonId !== undefined)
  ) {
    return {
      success: false,
      errors: ['Appointment type and reason apply only to a Consultation Appointment.'],
    };
  }

  if (
    !isProcedure &&
    (changes.roomId !== undefined ||
      changes.doctorId !== undefined ||
      changes.therapistId !== undefined)
  ) {
    return {
      success: false,
      errors: ['Doctor, Room and Therapist can be edited only on a Procedure Appointment.'],
    };
  }

  if (
    changes.therapistId !== undefined &&
    changes.therapistId !== appointment.therapist?.id &&
    !editor.canReassignTherapist
  ) {
    return {
      success: false,
      status: StatusCodes.FORBIDDEN,
      errors: [THERAPIST_REASSIGNMENT_FORBIDDEN_ERROR],
    };
  }

  const errors = isProcedure
    ? await procedureReferenceErrors(changes, appointment, validTenantId)
    : await consultationReferenceErrors(changes, appointment, validTenantId);

  if (errors.length > 0) return conflict(errors);

  return {
    success: true,
    data: {
      ...changes,
      id: idResult.data,
      tenantId: validTenantId,
      timeZone: tenant.timeZone,
    },
  };
}
