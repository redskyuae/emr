import { describe, expect, it } from 'vitest';

import {
  doctorCustomScheduleIdSchema,
  doctorCustomScheduleListParamsSchema,
  saveDoctorCustomScheduleSchema,
} from './doctor-custom-schedule-schema';

const payload = {
  type: 'HOURS',
  doctorId: 1,
  fromDate: '2026-12-31',
  toDate: '2026-12-31',
  rotaIds: [1],
};

function messages(overrides: object) {
  const result = saveDoctorCustomScheduleSchema.safeParse({ ...payload, ...overrides });
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
}

describe('saveDoctorCustomScheduleSchema', () => {
  it('should trim the reason and drop an empty one', () => {
    expect(saveDoctorCustomScheduleSchema.parse({ ...payload, reason: '  Eid ' }).reason).toBe(
      'Eid'
    );
    expect(saveDoctorCustomScheduleSchema.parse({ ...payload, reason: ' ' }).reason).toBe(
      undefined
    );
  });

  it('should default rotaIds to none for a day off', () => {
    const { rotaIds, ...withoutRotas } = payload;
    expect(rotaIds).toEqual([1]);
    expect(
      saveDoctorCustomScheduleSchema.parse({ ...withoutRotas, type: 'LEAVE' }).rotaIds
    ).toEqual([]);
  });

  it.each([
    [{ type: 'HOLIDAY' }, 'Type must be one of HOURS, WEEK_OFF, or LEAVE'],
    [{ rotaIds: [] }, 'Doctor rota is required'],
    [{ type: 'WEEK_OFF' }, 'Doctor rotas are only allowed for different hours'],
    [{ rotaIds: [1, 1] }, 'Doctor rota IDs must be unique'],
    [{ fromDate: undefined }, 'From date is required'],
    [{ fromDate: '2026-02-30' }, 'From date must be a valid date'],
    [{ toDate: '2026-12-30' }, 'To date must be on or after from date'],
    [{ toDate: '2028-01-01' }, 'A Custom Schedule can cover at most 366 days'],
    [{ reason: 'x'.repeat(101) }, 'Reason must be at most 100 characters'],
  ])('should reject %o', (overrides, message) => {
    expect(messages(overrides)).toContain(message);
  });

  it('should accept the longest period and reason', () => {
    expect(messages({ toDate: '2027-12-31', reason: 'x'.repeat(100) })).toEqual([]);
  });
});

describe('Doctor custom schedule params', () => {
  it('should coerce list params and reject reversed dates', () => {
    expect(
      doctorCustomScheduleListParamsSchema.parse({ tenantId: 't', page: '2', doctorId: '4' })
    ).toEqual({ tenantId: 't', page: 2, doctorId: 4 });
    expect(
      doctorCustomScheduleListParamsSchema.safeParse({
        tenantId: 't',
        fromDate: '2026-12-02',
        toDate: '2026-12-01',
      }).success
    ).toBe(false);
  });

  it('should reject an ID that is not a positive integer', () => {
    expect(doctorCustomScheduleIdSchema.safeParse('abc').success).toBe(false);
    expect(doctorCustomScheduleIdSchema.safeParse('0').success).toBe(false);
  });
});
