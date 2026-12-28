import { describe, expect, it } from 'vitest';

import { validateSettleAppointments } from './settle-appointments-validator';

describe('validateSettleAppointments', () => {
  it('should return the parsed time', () => {
    const now = new Date('2026-12-28T04:00:00Z');

    expect(validateSettleAppointments({ now })).toEqual({ success: true, data: { now } });
  });

  it('should answer 400 for a time that is not a date', () => {
    expect(validateSettleAppointments({ now: 'today' })).toEqual({
      success: false,
      errors: ['The time to settle Appointments at must be a valid date'],
      status: 400,
    });
  });
});
