import { StatusCodes } from 'http-status-codes';

import type { SingleQueryResult } from '@/app/api/lib/utils/types';
import type { AppointmentDoctorScope } from '../appointment-doctor-scope';
import { appointmentRepository } from '../repository/appointment-repository';
import type { Appointment } from '../schemas/appointment-schema';
import { validateGetTherapistDaySchedule } from '../validator/get-therapist-day-schedule-validator';

// The Appointments the Therapist Day View board shows: all but the cancelled ones.
const DAY_VIEW_STATUS_CATEGORIES = [
  'SCHEDULED',
  'CONFIRMED',
  'CHECKED_IN',
  'COMPLETED',
  'NO_SHOW',
] as const;
const SCHEDULE_LIMIT = 999;

export type TherapistDaySchedule = {
  /** ISO date, `YYYY-MM-DD`. */
  slotDate: string;
  /** The Therapists picked; undefined for every Therapist and the Appointments with none. */
  therapists?: Array<{ id: number; name: string }>;
  appointments: Appointment[];
};

/** One day's Appointments for the Therapist Day View, narrowed to the picked Therapists. */
export async function getTherapistDayScheduleQuery(
  input: unknown,
  tenantId: unknown,
  doctorScope: AppointmentDoctorScope
): Promise<SingleQueryResult<TherapistDaySchedule>> {
  const validation = await validateGetTherapistDaySchedule(input, tenantId);

  if (!validation.success) {
    return validation;
  }

  const { slotDate, therapists } = validation.data;

  if (doctorScope.restricted && doctorScope.doctorId === null) {
    return { success: true, data: { slotDate, therapists, appointments: [] } };
  }

  const { data, total } = await appointmentRepository.getAppointments({
    slotDate,
    tenantId: validation.data.tenantId,
    // One Therapist narrows the read itself; several are picked out of the day below.
    therapistId: therapists?.length === 1 ? therapists[0].id : undefined,
    ...(doctorScope.restricted && doctorScope.doctorId !== null
      ? { doctorId: doctorScope.doctorId }
      : {}),
    statusCategories: [...DAY_VIEW_STATUS_CATEGORIES],
    page: 1,
    limit: SCHEDULE_LIMIT,
  });

  // Only a single Therapist narrows the read, so the limit counts the whole day otherwise, and
  // picking fewer (but more than one) Therapists cannot bring it down.
  if (total > data.length) {
    return {
      success: false,
      errors: [
        therapists?.length === 1
          ? `Too many Appointments for this Therapist to export (${total}).`
          : `Too many Appointments on this day to export (${total}). Download one Therapist at a time.`,
      ],
      status: StatusCodes.CONFLICT,
    };
  }

  const picked = therapists ? new Set(therapists.map(({ id }) => id)) : null;
  const appointments = picked
    ? data.filter(({ therapist }) => therapist != null && picked.has(therapist.id))
    : data;

  return { success: true, data: { slotDate, therapists, appointments } };
}
