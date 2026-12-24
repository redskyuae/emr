import { StatusCodes } from 'http-status-codes';

import type { SingleQueryResult } from '@/app/api/lib/utils/types';
import {
  isAppointmentInDoctorScope,
  type AppointmentDoctorScope,
} from '../appointment-doctor-scope';
import { appointmentRepository } from '../repository/appointment-repository';
import type { Appointment } from '../schemas/appointment-schema';
import { validateGetAppointmentByBookingNumber } from '../validator/get-appointment-by-booking-number-validator';

export async function getAppointmentByBookingNumberQuery(
  bookingNumber: unknown,
  tenantId: unknown,
  doctorScope: AppointmentDoctorScope
): Promise<SingleQueryResult<Appointment>> {
  const validationResult = validateGetAppointmentByBookingNumber(bookingNumber, tenantId);

  if (!validationResult.success) {
    return { success: false, errors: validationResult.errors };
  }

  const appointment = await appointmentRepository.getAppointmentByBookingNumber(
    validationResult.data.bookingNumber,
    validationResult.data.tenantId
  );

  // Out of scope reads the same as not existing, so it does not reveal the Appointment.
  if (
    !appointment ||
    !(await isAppointmentInDoctorScope(appointment, validationResult.data.tenantId, doctorScope))
  ) {
    return {
      success: false,
      errors: [`Appointment ${validationResult.data.bookingNumber} is Invalid.`],
      status: StatusCodes.NOT_FOUND,
    };
  }

  return { success: true, data: appointment };
}
