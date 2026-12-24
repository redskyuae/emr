import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';

/** Who the user is when it comes to setting a Treatment. */
export type TreatmentEditor = {
  isAdmin: boolean;
  /** The active Doctor linked to the user, if any. */
  doctorId: number | null;
};

/**
 * Whether the user may add or change the Appointment's Treatment: they are its Doctor or a Tenant
 * Admin, and the Patient has not checked in yet. The API enforces the same rule.
 */
export function canSetAppointmentTreatment(
  appointment: Pick<Appointment, 'doctor' | 'appointmentStatus'>,
  { isAdmin, doctorId }: TreatmentEditor
) {
  const { category } = appointment.appointmentStatus;

  return (
    (isAdmin || (doctorId !== null && appointment.doctor?.id === doctorId)) &&
    (category === 'scheduled' || category === 'confirmed')
  );
}

export function setTreatmentLabel(appointment: Pick<Appointment, 'treatment'>) {
  return appointment.treatment ? 'Change Treatment' : 'Add Treatment';
}
