import { describe, expect, it } from 'vitest';

import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';
import { canSetAppointmentTreatment, setTreatmentLabel } from './appointment-treatment';

function appointment(category: Appointment['appointmentStatus']['category']) {
  return {
    doctor: { id: 11, name: 'Dr Kumar' },
    appointmentStatus: { id: 1, code: 'X', name: 'X', category },
  };
}

describe('canSetAppointmentTreatment', () => {
  it.each(['scheduled', 'confirmed'] as const)(
    'should allow the Doctor of a %s Appointment',
    (category) => {
      expect(canSetAppointmentTreatment(appointment(category), 11)).toBe(true);
    }
  );

  it.each(['checked_in', 'completed', 'cancelled', 'no_show'] as const)(
    'should refuse a %s Appointment',
    (category) => {
      expect(canSetAppointmentTreatment(appointment(category), 11)).toBe(false);
    }
  );

  it('should refuse another Doctor, a user with no Doctor, and an Appointment without one', () => {
    expect(canSetAppointmentTreatment(appointment('scheduled'), 12)).toBe(false);
    expect(canSetAppointmentTreatment(appointment('scheduled'), null)).toBe(false);
    expect(canSetAppointmentTreatment({ ...appointment('scheduled'), doctor: null }, 11)).toBe(
      false
    );
  });
});

describe('setTreatmentLabel', () => {
  it('should say whether a Treatment is added or changed', () => {
    expect(setTreatmentLabel({ treatment: null })).toBe('Add Treatment');
    expect(setTreatmentLabel({ treatment: { id: 1, code: 'ABH', name: 'Abhyanga' } })).toBe(
      'Change Treatment'
    );
  });
});
