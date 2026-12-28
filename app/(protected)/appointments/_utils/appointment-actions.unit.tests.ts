import { describe, expect, it } from 'vitest';

import { canDeleteAppointment, canEditAppointment } from './appointment-actions';

describe('Appointment actions', () => {
  it.each([
    ['scheduled', true, true],
    ['confirmed', true, true],
    ['checked_in', false, false],
    ['completed', false, false],
    ['cancelled', false, true],
    ['no_show', false, true],
  ] as const)('should decide for a %s Appointment', (category, editable, deletable) => {
    expect(canEditAppointment(category)).toBe(editable);
    expect(canDeleteAppointment(category)).toBe(deletable);
  });
});
