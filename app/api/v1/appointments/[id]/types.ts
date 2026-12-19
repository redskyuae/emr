import type {
  Appointment,
  UpdateAppointmentInput,
} from '@/app/api/lib/modules/appointment/schemas/appointment-schema';

export type GetAppointmentResponse = {
  data: Appointment;
};

export type UpdateAppointmentRequest = UpdateAppointmentInput;

export type UpdateAppointmentResponse = {
  data: Appointment;
};

export type DeleteAppointmentResponse = void;
