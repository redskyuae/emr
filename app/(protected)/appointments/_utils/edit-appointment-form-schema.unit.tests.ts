import { describe, expect, it } from 'vitest';

import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';
import {
  editAppointmentFormSchema,
  NO_DOCTOR,
  toEditAppointmentFormValues,
  toUpdateAppointmentRequest,
} from './edit-appointment-form-schema';

const consultation = {
  bookingPath: 'CONSULTATION',
  roomId: null,
  doctor: { id: 9, name: 'Dr Kumar' },
  remarks: null,
  appointmentMode: { id: 1 },
  appointmentType: { id: 2 },
  appointmentReason: { id: 3 },
} as Appointment;
const procedure = {
  bookingPath: 'PROCEDURE',
  roomId: 4,
  doctor: null,
  remarks: 'Quiet room',
  appointmentMode: null,
  appointmentType: null,
  appointmentReason: null,
} as Appointment;

describe('Edit Appointment form', () => {
  it('should turn an unchanged Consultation into the same request', () => {
    const values = editAppointmentFormSchema.parse(toEditAppointmentFormValues(consultation));

    expect(toUpdateAppointmentRequest(values)).toEqual({
      bookingPath: 'CONSULTATION',
      appointmentModeId: 1,
      appointmentTypeId: 2,
      appointmentReasonId: 3,
      remarks: undefined,
    });
  });

  it('should send a Procedure without a Doctor as null', () => {
    const values = editAppointmentFormSchema.parse(toEditAppointmentFormValues(procedure));

    expect(values.doctorId).toBe(NO_DOCTOR);
    expect(toUpdateAppointmentRequest(values)).toEqual({
      bookingPath: 'PROCEDURE',
      roomId: 4,
      doctorId: null,
      remarks: 'Quiet room',
    });
  });

  it('should require only the fields of the Booking Path', () => {
    const empty = { roomId: '', appointmentModeId: '', appointmentTypeId: '' };
    const messages = (appointment: Appointment) =>
      editAppointmentFormSchema
        .safeParse({ ...toEditAppointmentFormValues(appointment), ...empty })
        .error?.issues.map((issue) => issue.message);

    expect(messages(consultation)).toEqual([
      'Appointment Mode is required.',
      'Appointment Type is required.',
    ]);
    expect(messages(procedure)).toEqual(['Room is required.']);
  });

  it('should limit Remarks to 1000 characters', () => {
    const values = toEditAppointmentFormValues(consultation);

    expect(
      editAppointmentFormSchema.safeParse({ ...values, remarks: 'a'.repeat(1001) }).success
    ).toBe(false);
  });
});
