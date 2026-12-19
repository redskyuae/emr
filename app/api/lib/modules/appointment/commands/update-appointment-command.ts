import { StatusCodes } from 'http-status-codes';

import type { CommandResult } from '@/app/api/lib/utils/types';
import { appointmentRepository } from '../repository/appointment-repository';
import type { Appointment } from '../schemas/appointment-schema';
import { validateUpdateAppointment } from '../validator/update-appointment-validator';

export async function updateAppointmentCommand(
  id: unknown,
  payload: unknown,
  tenantId: string
): Promise<CommandResult<Appointment>> {
  const validationResult = await validateUpdateAppointment(id, payload, tenantId);

  if (!validationResult.success) return validationResult;

  const result = await appointmentRepository.updateAppointment(validationResult.data);

  if (result.success) return result;

  if (result.outcome === 'not-found') {
    return {
      success: false,
      status: StatusCodes.NOT_FOUND,
      errors: [`Appointment ${validationResult.data.id} was not found.`],
    };
  }

  if (result.outcome === 'ineligible') {
    return {
      success: false,
      status: StatusCodes.CONFLICT,
      errors: ['Only Scheduled or Confirmed Appointments can be edited.'],
    };
  }

  if (result.outcome === 'booking-path-mismatch') {
    return {
      success: false,
      status: StatusCodes.CONFLICT,
      errors: ['Appointment Booking Path cannot be changed when editing.'],
    };
  }

  return {
    success: false,
    status: StatusCodes.CONFLICT,
    errors: ['The selected Room is already booked for this time.'],
  };
}
