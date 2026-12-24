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
      expect(
        canSetAppointmentTreatment(appointment(category), { isAdmin: false, doctorId: 11 })
      ).toBe(true);
    }
  );

  it.each(['checked_in', 'completed', 'cancelled', 'no_show'] as const)(
    'should refuse a %s Appointment',
    (category) => {
      expect(
        canSetAppointmentTreatment(appointment(category), { isAdmin: false, doctorId: 11 })
      ).toBe(false);
    }
  );

  it('should refuse another Doctor, a user with no Doctor, and an Appointment without one', () => {
    expect(
      canSetAppointmentTreatment(appointment('scheduled'), { isAdmin: false, doctorId: 12 })
    ).toBe(false);
    expect(
      canSetAppointmentTreatment(appointment('scheduled'), { isAdmin: false, doctorId: null })
    ).toBe(false);
    expect(
      canSetAppointmentTreatment(
        { ...appointment('scheduled'), doctor: null },
        { isAdmin: false, doctorId: 11 }
      )
    ).toBe(false);
  });
});

describe('canSetAppointmentTreatment for a Tenant Admin', () => {
  const admin = { isAdmin: true, doctorId: null };

  it('should allow any open Appointment, with or without a Doctor', () => {
    expect(canSetAppointmentTreatment(appointment('scheduled'), admin)).toBe(true);
    expect(canSetAppointmentTreatment({ ...appointment('confirmed'), doctor: null }, admin)).toBe(
      true
    );
  });

  it('should still refuse one that is past check-in', () => {
    expect(canSetAppointmentTreatment(appointment('checked_in'), admin)).toBe(false);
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
