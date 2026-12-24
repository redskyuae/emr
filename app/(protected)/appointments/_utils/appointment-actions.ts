import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';

type AppointmentStatusCategory = Appointment['appointmentStatus']['category'];

/** The API enforces both rules, and refuses to delete an Appointment that has a Visit. */
export function canEditAppointment(category: AppointmentStatusCategory) {
  return category === 'scheduled' || category === 'confirmed';
}

export function canDeleteAppointment(category: AppointmentStatusCategory) {
  return category !== 'checked_in' && category !== 'completed';
}
