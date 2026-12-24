import { z } from 'zod';

import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';
import type { UpdateAppointmentRequest } from '@/app/api/v1/appointments/[id]/types';

/** The Doctor option of a Procedure that has none; a Select item cannot be empty. */
export const NO_DOCTOR = 'none';

export const editAppointmentFormSchema = z.object({
  roomId: z.string(),
  doctorId: z.string(),
  therapistId: z.string(),
  appointmentTypeId: z.string(),
  appointmentReasonId: z.string(),
  remarks: z.string().trim().max(1000, 'Remarks must be at most 1000 characters.'),
});

export type EditAppointmentFormValues = z.infer<typeof editAppointmentFormSchema>;

function idValue(reference: { id: number } | null | undefined) {
  return reference ? String(reference.id) : '';
}

export function toEditAppointmentFormValues(appointment: Appointment): EditAppointmentFormValues {
  return {
    remarks: appointment.remarks ?? '',
    therapistId: idValue(appointment.therapist),
    doctorId: idValue(appointment.doctor) || NO_DOCTOR,
    appointmentTypeId: idValue(appointment.appointmentType),
    appointmentReasonId: idValue(appointment.appointmentReason),
    roomId: appointment.roomId ? String(appointment.roomId) : '',
  };
}

/** Only what changed, so a detail the user left alone is never checked or written again. */
export function toUpdateAppointmentRequest(
  appointment: Appointment,
  values: EditAppointmentFormValues
): UpdateAppointmentRequest {
  const initial = toEditAppointmentFormValues(appointment);
  const changedId = (
    field: 'roomId' | 'therapistId' | 'appointmentTypeId' | 'appointmentReasonId'
  ) =>
    values[field] && values[field] !== initial[field] ? { [field]: Number(values[field]) } : {};

  return {
    ...(values.remarks.trim() === initial.remarks
      ? {}
      : { remarks: values.remarks.trim() || null }),
    ...(appointment.bookingPath === 'PROCEDURE'
      ? {
          ...changedId('roomId'),
          ...changedId('therapistId'),
          ...(values.doctorId === initial.doctorId
            ? {}
            : { doctorId: values.doctorId === NO_DOCTOR ? null : Number(values.doctorId) }),
        }
      : { ...changedId('appointmentTypeId'), ...changedId('appointmentReasonId') }),
  };
}

export type EditOption = { value: string; label: string; disabled?: boolean };

/** Keeps the booked choice on offer even when it is retired, or the user cannot list its kind. */
export function withCurrentOption(
  options: EditOption[],
  current: { value: string; label: string }
): EditOption[] {
  if (!current.value) return options;

  return options.some(({ value }) => value === current.value)
    ? options.map((option) =>
        option.value === current.value ? { ...option, disabled: false } : option
      )
    : [current, ...options];
}
