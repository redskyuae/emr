import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';

/**
 * Whether this Doctor may add or change the Appointment's Treatment: it is booked with them and
 * the Patient has not checked in yet. The API enforces the same rule.
 */
export function canSetAppointmentTreatment(
  appointment: Pick<Appointment, 'doctor' | 'appointmentStatus'>,
  ownDoctorId: number | null
) {
  const { category } = appointment.appointmentStatus;

  return (
    ownDoctorId !== null &&
    appointment.doctor?.id === ownDoctorId &&
    (category === 'scheduled' || category === 'confirmed')
  );
}

export function setTreatmentLabel(appointment: Pick<Appointment, 'treatment'>) {
  return appointment.treatment ? 'Change Treatment' : 'Add Treatment';
}
