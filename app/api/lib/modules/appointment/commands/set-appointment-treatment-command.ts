import { StatusCodes } from 'http-status-codes';

import type { CommandResult } from '@/app/api/lib/utils/types';
import { appointmentRepository } from '../repository/appointment-repository';
import type { Appointment } from '../schemas/appointment-schema';
import {
  NOT_OWN_APPOINTMENT_ERROR,
  TREATMENT_NOT_CHANGEABLE_ERROR,
  validateSetAppointmentTreatment,
} from '../validator/set-appointment-treatment-validator';

/** Adds or changes the Treatment of an Appointment, for the Doctor it is booked with or a Tenant Admin. */
export async function setAppointmentTreatmentCommand(
  id: unknown,
  payload: unknown,
  userId: string,
  tenantId: string
): Promise<CommandResult<Appointment>> {
  const validation = await validateSetAppointmentTreatment(id, payload, userId, tenantId);

  if (!validation.success) return validation;

  const result = await appointmentRepository.setAppointmentTreatment(validation.data);

  if (result.success) return result;

  // The Appointment, Treatment or Plan changed between the checks above and the write.
  switch (result.outcome) {
    case 'not-found':
      return {
        success: false,
        status: StatusCodes.NOT_FOUND,
        errors: [`Appointment ${validation.data.id} was not found.`],
      };
    case 'not-own':
      return { success: false, status: StatusCodes.FORBIDDEN, errors: [NOT_OWN_APPOINTMENT_ERROR] };
    case 'ineligible':
      return {
        success: false,
        status: StatusCodes.CONFLICT,
        errors: [TREATMENT_NOT_CHANGEABLE_ERROR],
      };
    case 'treatment-invalid':
      return {
        success: false,
        status: StatusCodes.CONFLICT,
        errors: [`Treatment ${validation.data.treatmentId} is Invalid.`],
      };
    case 'therapist-unskilled':
      return {
        success: false,
        status: StatusCodes.CONFLICT,
        errors: [
          'The assigned Therapist does not have the Therapist Skill this Treatment requires.',
        ],
      };
    case 'plan-session-unavailable':
      return {
        success: false,
        status: StatusCodes.CONFLICT,
        errors: ['Patient Treatment Plan Session is not available.'],
      };
  }
}
