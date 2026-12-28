import { describe, expect, it } from 'vitest';

import { settleAppointmentsSchema } from './settle-appointments-schema';

describe('settleAppointmentsSchema', () => {
  it('should accept a date', () => {
    const now = new Date('2026-12-28T04:00:00Z');

    expect(settleAppointmentsSchema.parse({ now })).toEqual({ now });
  });

  it.each([undefined, '2026-12-28', new Date('nonsense')])('should reject %s', (now) => {
    const result = settleAppointmentsSchema.safeParse({ now });

    expect(result.error?.issues.map(({ message }) => message)).toEqual([
      'The time to settle Appointments at must be a valid date',
    ]);
  });
});
