import { StatusCodes } from 'http-status-codes';

import type { CommandResult } from '@/app/api/lib/utils/types';
import { appointmentRepository } from '../repository/appointment-repository';
import { validateDeleteAppointment } from '../validator/delete-appointment-validator';

export async function deleteAppointmentCommand(
  id: unknown,
  tenantId: string
): Promise<CommandResult<{ id: number }>> {
  const validationResult = await validateDeleteAppointment(id, tenantId);

  if (!validationResult.success) return validationResult;

  const result = await appointmentRepository.deleteAppointment(
    validationResult.data.id,
    validationResult.data.tenantId
  );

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
      errors: ['Only Scheduled or Confirmed Appointments can be deleted.'],
    };
  }

  return {
    success: false,
    status: StatusCodes.CONFLICT,
    errors: ['An Appointment with a Visit cannot be deleted. Cancel it instead.'],
  };
}
