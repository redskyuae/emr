import { describe, expect, it } from 'vitest';

import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';
import {
  NO_DOCTOR,
  editAppointmentFormSchema,
  toEditAppointmentFormValues,
  toUpdateAppointmentRequest,
  withCurrentOption,
} from './edit-appointment-form';

const consultation = {
  roomId: null,
  therapist: null,
  remarks: 'Old note',
  bookingPath: 'CONSULTATION',
  doctor: { id: 3, name: 'Dr Kumar' },
  appointmentType: { id: 1 },
  appointmentReason: { id: 2 },
} as Appointment;
const procedure = {
  ...consultation,
  roomId: 6,
  remarks: null,
  bookingPath: 'PROCEDURE',
  therapist: { id: 8, name: 'Leela' },
  appointmentType: null,
  appointmentReason: null,
} as Appointment;

function request(appointment: Appointment, changes: object) {
  return toUpdateAppointmentRequest(appointment, {
    ...toEditAppointmentFormValues(appointment),
    ...changes,
  });
}

describe('toUpdateAppointmentRequest', () => {
  it('should send nothing when nothing changed', () => {
    expect(request(consultation, {})).toEqual({});
    expect(request(procedure, { remarks: '  ' })).toEqual({});
  });

  it('should send only the changed Consultation details', () => {
    expect(request(consultation, { appointmentReasonId: '5' })).toEqual({ appointmentReasonId: 5 });
    expect(request(consultation, { remarks: '' })).toEqual({ remarks: null });
  });

  it('should send only the changed Procedure details', () => {
    expect(request(procedure, { roomId: '7', therapistId: '9' })).toEqual({
      roomId: 7,
      therapistId: 9,
    });
    expect(request(procedure, { doctorId: NO_DOCTOR })).toEqual({ doctorId: null });
    expect(request({ ...procedure, doctor: null }, { doctorId: '4' })).toEqual({ doctorId: 4 });
  });
});

describe('editAppointmentFormSchema', () => {
  it('should limit Remarks', () => {
    const values = toEditAppointmentFormValues(consultation);

    expect(editAppointmentFormSchema.safeParse(values).success).toBe(true);
    expect(
      editAppointmentFormSchema.safeParse({ ...values, remarks: 'a'.repeat(1001) }).success
    ).toBe(false);
  });
});

describe('withCurrentOption', () => {
  const options = [{ value: '1', label: 'One', disabled: true }];

  it('should keep the current choice, whether or not it is listed', () => {
    expect(withCurrentOption(options, { value: '1', label: 'x' })).toEqual([
      { value: '1', label: 'One', disabled: false },
    ]);
    expect(withCurrentOption(options, { value: '2', label: 'Two' })).toEqual([
      { value: '2', label: 'Two' },
      ...options,
    ]);
    expect(withCurrentOption(options, { value: '', label: '' })).toEqual(options);
  });
});
