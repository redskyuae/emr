import { StatusCodes } from 'http-status-codes';

import type { ValidationResult } from '@/app/api/lib/utils/types';
import { formatValidationErrors } from '@/app/api/lib/utils/utils';
import {
  isAppointmentInDoctorScope,
  resolveAppointmentDoctorScope,
} from '../appointment-doctor-scope';
import { appointmentRepository } from '../repository/appointment-repository';
import { appointmentIdSchema, appointmentTenantIdSchema } from '../schemas/appointment-schema';

export const APPOINTMENT_NOT_DELETABLE_ERROR =
  'Checked In and Completed Appointments cannot be deleted.';

/** Whether a Visit refers to the Appointment is checked with the write, where it cannot change. */
export async function validateDeleteAppointment(
  id: unknown,
  userId: string,
  tenantId: unknown
): Promise<ValidationResult<{ id: number; tenantId: string }>> {
  const idResult = appointmentIdSchema.safeParse(id);
  const tenantIdResult = appointmentTenantIdSchema.safeParse(tenantId);

  if (!idResult.success || !tenantIdResult.success) {
    return {
      success: false,
      errors: [
        ...(idResult.success ? [] : formatValidationErrors(idResult.error)),
        ...(tenantIdResult.success ? [] : formatValidationErrors(tenantIdResult.error)),
      ],
    };
  }

  const data = { id: idResult.data, tenantId: tenantIdResult.data };
  const [appointment, scope] = await Promise.all([
    appointmentRepository.getAppointmentById(data.id, data.tenantId),
    resolveAppointmentDoctorScope(userId, data.tenantId),
  ]);

  if (!appointment || !(await isAppointmentInDoctorScope(appointment, data.tenantId, scope))) {
    return {
      success: false,
      status: StatusCodes.NOT_FOUND,
      errors: [`Appointment ${data.id} was not found.`],
    };
  }

  const { category } = appointment.appointmentStatus;

  if (category === 'checked_in' || category === 'completed') {
    return {
      success: false,
      status: StatusCodes.CONFLICT,
      errors: [APPOINTMENT_NOT_DELETABLE_ERROR],
    };
  }

  return { success: true, data };
}
