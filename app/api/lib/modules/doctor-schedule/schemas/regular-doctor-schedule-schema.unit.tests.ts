import { describe, expect, it } from 'vitest';

import {
  doctorScheduleAppointmentsParamsSchema,
  saveRegularDoctorScheduleSchema,
} from './doctor-schedule-schema';

const payload = {
  doctorId: 1,
  cycleWeeks: 1,
  slotFromDate: '2026-12-07',
  slotToDate: '2026-12-20',
  slotDurationMinutes: 15,
  days: [{ cycleDay: 0, rotaIds: [1, 2] }],
};

function messages(overrides: object) {
  const result = saveRegularDoctorScheduleSchema.safeParse({ ...payload, ...overrides });
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
}

describe('saveRegularDoctorScheduleSchema', () => {
  it('should accept a weekly and a two week pattern', () => {
    expect(messages({})).toEqual([]);
    expect(messages({ cycleWeeks: 2, days: [{ cycleDay: 13, rotaIds: [1] }] })).toEqual([]);
  });

  it.each([
    [{ days: [] }, 'Choose hours for at least one day'],
    [{ cycleWeeks: 3 }, 'Cycle weeks must be 1 or 2'],
    [{ days: [{ cycleDay: 7, rotaIds: [1] }] }, 'Cycle day must fall within the cycle weeks'],
    [{ days: [{ cycleDay: -1, rotaIds: [1] }] }, 'Cycle day cannot be negative'],
    [{ slotToDate: '2026-12-01' }, 'Slot to date must be on or after slot from date'],
    [
      {
        days: [
          { cycleDay: 0, rotaIds: [1] },
          { cycleDay: 0, rotaIds: [2] },
        ],
      },
      'Each cycle day can appear only once',
    ],
  ])('should reject %o', (overrides, message) => {
    expect(messages(overrides)).toContain(message);
  });

  it('should reject a day without rotas and an unknown field', () => {
    expect(messages({ days: [{ cycleDay: 0, rotaIds: [] }] })).toHaveLength(1);
    expect(messages({ tenantId: 'tenant-2' })).toHaveLength(1);
  });
});

describe('doctorScheduleAppointmentsParamsSchema', () => {
  it('should turn outsideHours into a boolean and coerce the Doctor', () => {
    expect(
      doctorScheduleAppointmentsParamsSchema.parse({
        tenantId: 'tenant-1',
        doctorId: '3',
        outsideHours: 'false',
      })
    ).toEqual({ tenantId: 'tenant-1', doctorId: 3, outsideHours: false });
  });

  it('should reject reversed dates and an unknown outsideHours', () => {
    const base = { tenantId: 'tenant-1' };
    expect(
      doctorScheduleAppointmentsParamsSchema.safeParse({
        ...base,
        fromDate: '2026-12-02',
        toDate: '2026-12-01',
      }).success
    ).toBe(false);
    expect(
      doctorScheduleAppointmentsParamsSchema.safeParse({ ...base, outsideHours: 'yes' }).success
    ).toBe(false);
  });
});
