import { describe, expect, it } from 'vitest';

import { canChangeAppointment } from './appointment-eligibility';

describe('Appointment eligibility', () => {
  it.each([
    ['scheduled', true],
    ['confirmed', true],
    ['checked_in', false],
    ['completed', false],
    ['cancelled', false],
    ['no_show', false],
  ] as const)('should return whether a %s Appointment can change as %s', (category, expected) => {
    expect(canChangeAppointment(category)).toBe(expected);
  });
});
