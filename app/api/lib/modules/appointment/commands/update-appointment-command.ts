import { StatusCodes } from 'http-status-codes';

import type { CommandResult } from '@/app/api/lib/utils/types';
import {
  appointmentRepository,
  type UpdateAppointmentRepositoryResult,
} from '../repository/appointment-repository';
import type { Appointment } from '../schemas/appointment-schema';
import {
  APPOINTMENT_NOT_EDITABLE_ERROR,
  validateUpdateAppointment,
  type AppointmentEditor,
} from '../validator/update-appointment-validator';

type FailedOutcome = Extract<UpdateAppointmentRepositoryResult, { success: false }>['outcome'];

const CONFLICT_ERRORS: Record<Exclude<FailedOutcome, 'not-found'>, string> = {
  ineligible: APPOINTMENT_NOT_EDITABLE_ERROR,
  'room-unavailable': 'The selected Room is already booked for this time.',
  'therapist-unavailable': 'The selected Therapist is already booked for this time.',
  'therapist-unskilled': 'The selected Therapist does not have the required Therapist Skill.',
  'therapist-past': 'The Therapist of a past Appointment cannot be changed.',
  'invalid-reference': 'The selected Doctor, Room or Therapist is no longer available.',
};

/** Edits the booking details of an Appointment, but not its schedule or its Treatment. */
export async function updateAppointmentCommand(
  id: unknown,
  payload: unknown,
  editor: AppointmentEditor,
  tenantId: string
): Promise<CommandResult<Appointment>> {
  const validation = await validateUpdateAppointment(id, payload, editor, tenantId);

  if (!validation.success) return validation;

  const result = await appointmentRepository.updateAppointment(validation.data);

  if (result.success) return result;

  if (result.outcome === 'not-found') {
    return {
      success: false,
      status: StatusCodes.NOT_FOUND,
      errors: [`Appointment ${validation.data.id} was not found.`],
    };
  }

  return {
    success: false,
    status: StatusCodes.CONFLICT,
    errors: [CONFLICT_ERRORS[result.outcome]],
  };
}
