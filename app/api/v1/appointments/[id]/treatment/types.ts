import type {
  Appointment,
  SetAppointmentTreatmentInput,
} from '@/app/api/lib/modules/appointment/schemas/appointment-schema';

export type SetAppointmentTreatmentRequest = SetAppointmentTreatmentInput;

export type SetAppointmentTreatmentResponse = {
  data: Appointment;
};
