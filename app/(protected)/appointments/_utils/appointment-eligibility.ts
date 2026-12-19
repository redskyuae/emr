import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';

type AppointmentStatusCategory = Appointment['appointmentStatus']['category'];

/** Edit, Reschedule, Cancel and Delete all need a Scheduled or Confirmed Appointment. */
export function canChangeAppointment(category: AppointmentStatusCategory) {
  return category === 'scheduled' || category === 'confirmed';
}
