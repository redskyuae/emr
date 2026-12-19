import { StatusCodes } from 'http-status-codes';

import type { ValidationResult } from '@/app/api/lib/utils/types';
import { appointmentRepository } from '../repository/appointment-repository';
import {
  type GetAppointmentByIdInput,
  validateGetAppointmentById,
} from './get-appointment-by-id-validator';

export async function validateDeleteAppointment(
  id: unknown,
  tenantId: unknown
): Promise<ValidationResult<GetAppointmentByIdInput>> {
  const idResult = validateGetAppointmentById(id, tenantId);

  if (!idResult.success) return idResult;

  const appointment = await appointmentRepository.getAppointmentById(
    idResult.data.id,
    idResult.data.tenantId
  );

  if (!appointment) {
    return {
      success: false,
      status: StatusCodes.NOT_FOUND,
      errors: [`Appointment ${idResult.data.id} was not found.`],
    };
  }

  if (
    appointment.appointmentStatus.category !== 'scheduled' &&
    appointment.appointmentStatus.category !== 'confirmed'
  ) {
    return {
      success: false,
      status: StatusCodes.CONFLICT,
      errors: ['Only Scheduled or Confirmed Appointments can be deleted.'],
    };
  }

  return idResult;
}
