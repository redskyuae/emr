import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';

/** What the list calls an Appointment's type: a first Consultation (`NEW`) reads as Consultation. */
export function appointmentTypeLabel({
  bookingPath,
  appointmentType,
}: Pick<Appointment, 'bookingPath' | 'appointmentType'>) {
  if (!appointmentType) return bookingPath === 'PROCEDURE' ? 'Procedure' : 'Consultation';

  return appointmentType.code.trim().toUpperCase() === 'NEW'
    ? 'Consultation'
    : appointmentType.code;
}
