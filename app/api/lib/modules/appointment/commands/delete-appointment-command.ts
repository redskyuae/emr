import { StatusCodes } from 'http-status-codes';

import type { CommandResult } from '@/app/api/lib/utils/types';
import { appointmentRepository } from '../repository/appointment-repository';
import {
  APPOINTMENT_NOT_DELETABLE_ERROR,
  validateDeleteAppointment,
} from '../validator/delete-appointment-validator';

/** Removes an Appointment booked by mistake; one that led to a Visit stays on record. */
export async function deleteAppointmentCommand(
  id: unknown,
  userId: string,
  tenantId: string
): Promise<CommandResult<{ id: number }>> {
  const validation = await validateDeleteAppointment(id, userId, tenantId);

  if (!validation.success) return validation;

  const { id: appointmentId } = validation.data;
  const outcome = await appointmentRepository.deleteAppointment(
    appointmentId,
    validation.data.tenantId
  );

  switch (outcome) {
    case 'deleted':
      return { success: true, data: { id: appointmentId } };
    case 'not-found':
      return {
        success: false,
        status: StatusCodes.NOT_FOUND,
        errors: [`Appointment ${appointmentId} was not found.`],
      };
    case 'ineligible':
      return {
        success: false,
        status: StatusCodes.CONFLICT,
        errors: [APPOINTMENT_NOT_DELETABLE_ERROR],
      };
    case 'has-visit':
      return {
        success: false,
        status: StatusCodes.CONFLICT,
        errors: ['An Appointment with a Visit cannot be deleted.'],
      };
  }
}
