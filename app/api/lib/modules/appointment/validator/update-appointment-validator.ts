import { StatusCodes } from 'http-status-codes';

import type { ValidationResult } from '@/app/api/lib/utils/types';
import { formatValidationErrors } from '@/app/api/lib/utils/utils';
import { appointmentModeRepository } from '../../appointment-mode/repository/appointment-mode-repository';
import { appointmentReasonRepository } from '../../appointment-reason/repository/appointment-reason-repository';
import { appointmentTypeRepository } from '../../appointment-type/repository/appointment-type-repository';
import { doctorRepository } from '../../doctor/repository/doctor-repository';
import { roomRepository } from '../../room/repository/room-repository';
import { appointmentRepository } from '../repository/appointment-repository';
import {
  type Appointment,
  appointmentIdSchema,
  appointmentTenantIdSchema,
  type UpdateAppointmentInput,
  updateAppointmentSchema,
  type ValidatedUpdateAppointmentData,
} from '../schemas/appointment-schema';

// Only a reference that changes is checked: an Appointment booked with a Mode, Doctor or Room
// that has since been removed or deactivated must still accept a correction to its other details.
async function getReferenceErrors(
  data: UpdateAppointmentInput,
  appointment: Appointment,
  tenantId: string
): Promise<string[]> {
  const errors: string[] = [];

  if (data.bookingPath === 'CONSULTATION') {
    const [mode, type, reason] = await Promise.all([
      data.appointmentModeId === appointment.appointmentMode?.id ||
        appointmentModeRepository.getAppointmentModeById(data.appointmentModeId, tenantId),
      data.appointmentTypeId === appointment.appointmentType?.id ||
        appointmentTypeRepository.getAppointmentTypeById(data.appointmentTypeId, tenantId),
      data.appointmentReasonId === appointment.appointmentReason?.id ||
        appointmentReasonRepository.getAppointmentReasonById(data.appointmentReasonId, tenantId),
    ]);

    if (!mode) errors.push(`Appointment mode ${data.appointmentModeId} is Invalid.`);
    if (!type) errors.push(`Appointment type ${data.appointmentTypeId} is Invalid.`);
    if (!reason) errors.push(`Appointment reason ${data.appointmentReasonId} is Invalid.`);

    return errors;
  }

  if (data.doctorId !== null && data.doctorId !== appointment.doctor?.id) {
    const doctor = await doctorRepository.getDoctorById(data.doctorId, tenantId);

    if (!doctor) {
      errors.push(`Doctor ${data.doctorId} is Invalid.`);
    } else if (!doctor.isActive) {
      errors.push(`Doctor ${data.doctorId} is inactive and cannot be assigned to an Appointment.`);
    }
  }

  if (data.roomId !== appointment.roomId) {
    const room = await roomRepository.getRoomById(data.roomId, tenantId);

    if (!room) {
      errors.push(`Room ${data.roomId} is Invalid.`);
    } else if (room.status !== 'AVAILABLE') {
      errors.push(`Room ${data.roomId} is not available for an Appointment.`);
    }
  }

  return errors;
}

export async function validateUpdateAppointment(
  id: unknown,
  payload: unknown,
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

  const appointment = await appointmentRepository.getAppointmentById(
    idResult.data,
    tenantIdResult.data
  );

  if (!appointment) {
    return {
      success: false,
      status: StatusCodes.NOT_FOUND,
      errors: [`Appointment ${idResult.data} was not found.`],
    };
  }

  if (
    appointment.appointmentStatus.category !== 'scheduled' &&
    appointment.appointmentStatus.category !== 'confirmed'
  ) {
    return {
      success: false,
      status: StatusCodes.CONFLICT,
      errors: ['Only Scheduled or Confirmed Appointments can be edited.'],
    };
  }

  if (appointment.bookingPath !== payloadResult.data.bookingPath) {
    return {
      success: false,
      status: StatusCodes.CONFLICT,
      errors: ['Appointment Booking Path cannot be changed when editing.'],
    };
  }

  const errors = await getReferenceErrors(payloadResult.data, appointment, tenantIdResult.data);

  if (errors.length > 0) {
    return { success: false, errors, status: StatusCodes.CONFLICT };
  }

  return {
    success: true,
    data: { id: idResult.data, tenantId: tenantIdResult.data, ...payloadResult.data },
  };
}
