import { z } from 'zod';

import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';
import type { UpdateAppointmentRequest } from '@/app/api/v1/appointments/[id]/types';

/** The Doctor option for a Procedure with no Doctor; the API takes it as null. */
export const NO_DOCTOR = 'not-applicable';

const requiredFields = {
  PROCEDURE: [['roomId', 'Room is required.']],
  CONSULTATION: [
    ['appointmentModeId', 'Appointment Mode is required.'],
    ['appointmentTypeId', 'Appointment Type is required.'],
    ['appointmentReasonId', 'Appointment Reason is required.'],
  ],
} as const;

export const editAppointmentFormSchema = z
  .object({
    roomId: z.string(),
    doctorId: z.string(),
    bookingPath: z.enum(['CONSULTATION', 'PROCEDURE']),
    appointmentModeId: z.string(),
    appointmentTypeId: z.string(),
    appointmentReasonId: z.string(),
    remarks: z.string().trim().max(1000, 'Remarks must be at most 1000 characters.'),
  })
  .superRefine((values, context) => {
    for (const [field, message] of requiredFields[values.bookingPath]) {
      if (!values[field]) context.addIssue({ code: 'custom', path: [field], message });
    }
  });

export type EditAppointmentFormValues = z.infer<typeof editAppointmentFormSchema>;

export function toEditAppointmentFormValues(appointment: Appointment): EditAppointmentFormValues {
  return {
    roomId: String(appointment.roomId ?? ''),
    doctorId: String(appointment.doctor?.id ?? NO_DOCTOR),
    bookingPath: appointment.bookingPath,
    appointmentModeId: String(appointment.appointmentMode?.id ?? ''),
    appointmentTypeId: String(appointment.appointmentType?.id ?? ''),
    appointmentReasonId: String(appointment.appointmentReason?.id ?? ''),
    remarks: appointment.remarks ?? '',
  };
}

export function toUpdateAppointmentRequest(
  values: EditAppointmentFormValues
): UpdateAppointmentRequest {
  const remarks = values.remarks || undefined;

  if (values.bookingPath === 'PROCEDURE') {
    return {
      remarks,
      bookingPath: 'PROCEDURE',
      roomId: Number(values.roomId),
      doctorId: values.doctorId === NO_DOCTOR ? null : Number(values.doctorId),
    };
  }

  return {
    remarks,
    bookingPath: 'CONSULTATION',
    appointmentModeId: Number(values.appointmentModeId),
    appointmentTypeId: Number(values.appointmentTypeId),
    appointmentReasonId: Number(values.appointmentReasonId),
  };
}
