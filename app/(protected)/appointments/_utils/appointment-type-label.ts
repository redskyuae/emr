import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';

/** What the list calls an Appointment's type: a first Consultation (`NEW`) reads as Consultation. */
export function appointmentTypeLabel({
  bookingPath,
  appointmentType,
}: Pick<Appointment, 'bookingPath' | 'appointmentType'>) {
  const code = appointmentType?.code ?? bookingPath;

  return code.trim().toUpperCase() === 'NEW' ? 'Consultation' : code;
}
