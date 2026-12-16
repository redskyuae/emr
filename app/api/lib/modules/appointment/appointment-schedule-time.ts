// How a day's schedule reads an Appointment's time and service. Shared by the Therapist Day View
// board and its downloaded schedule, so a booking shows the same time on screen and on paper.

import type { Appointment } from './schemas/appointment-schema';

function minutesFromTime(value: string) {
  const match = /^(\d{1,2}):(\d{2})/.exec(value);

  if (!match) {
    return Number.NaN;
  }

  return Number(match[1]) * 60 + Number(match[2]);
}

/** `8:00 AM`, the way the Therapists' schedule sheet writes its times. */
export function formatClockTime(totalMinutes: number) {
  const hours24 = Math.floor(totalMinutes / 60) % 24;
  const minutes = totalMinutes % 60;
  const period = hours24 < 12 ? 'AM' : 'PM';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;

  return `${hours12}:${String(minutes).padStart(2, '0')} ${period}`;
}

/** A booking's time, saying so rather than guessing when its end was not recorded. */
export function formatBookingTime(startMinutes: number, endMinutes: number | null) {
  return endMinutes === null
    ? `${formatClockTime(startMinutes)} – end not recorded`
    : `${formatClockTime(startMinutes)} – ${formatClockTime(endMinutes)}`;
}

/** `1 h 30 min`, `45 min` or `2 h`. */
export function formatDuration(totalMinutes: number) {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours === 0) return `${minutes} min`;
  if (minutes === 0) return `${hours} h`;

  return `${hours} h ${minutes} min`;
}

/**
 * The Appointment's time: its start and end time, or else its reserved slots, where the last slot
 * runs as long as the gap between slots. One slot alone has no length the Appointment records
 * (older Consultation Appointments keep only slot starts), so its end is null rather than a guess.
 */
export function appointmentTimeRange(
  appointment: Pick<Appointment, 'startTime' | 'endTime' | 'slots'>
): { startMinutes: number; endMinutes: number | null } | null {
  if (appointment.startTime && appointment.endTime) {
    const startMinutes = minutesFromTime(appointment.startTime);
    const endMinutes = minutesFromTime(appointment.endTime);

    if (Number.isFinite(startMinutes) && endMinutes > startMinutes) {
      return { startMinutes, endMinutes };
    }
  }

  const slotMinutes = appointment.slots
    .map(({ slotTime }) => minutesFromTime(slotTime))
    .filter(Number.isFinite)
    .sort((left, right) => left - right);
  const first = slotMinutes[0];
  const last = slotMinutes.at(-1);

  if (first === undefined || last === undefined) {
    return null;
  }

  const slotLength = slotMinutes.length > 1 ? slotMinutes[1] - slotMinutes[0] : 0;

  return { startMinutes: first, endMinutes: slotLength > 0 ? last + slotLength : null };
}

/** What the Patient is booked for: the Procedure, the Treatment, or the kind of Appointment. */
export function appointmentServiceLabel(appointment: Appointment) {
  return (
    appointment.treatmentSession?.procedure ??
    appointment.treatment?.name ??
    appointment.appointmentType?.name ??
    (appointment.bookingPath === 'PROCEDURE' ? 'Procedure' : 'Consultation')
  );
}

export function patientFullName(appointment: Pick<Appointment, 'patient'>) {
  const { firstName, lastName } = appointment.patient;

  return [firstName, lastName].filter(Boolean).join(' ');
}
