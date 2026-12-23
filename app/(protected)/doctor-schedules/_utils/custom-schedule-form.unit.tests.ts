import { describe, expect, it } from 'vitest';

import { createCustomScheduleFormSchema, findRotaByTimes } from './custom-schedule-form';

const rotas = [
  { id: 1, fromTime: '08:00', toTime: '12:00' },
  { id: 2, fromTime: '11:00', toTime: '15:00' },
  { id: 3, fromTime: '12:00', toTime: '16:00' },
];
const schema = createCustomScheduleFormSchema('2026-12-22', rotas);
const values = {
  type: 'HOURS',
  reason: '',
  doctorId: '1',
  fromDate: '2026-12-22',
  toDate: '2026-12-22',
  rotaIds: [1],
  hasOtherHours: false,
  otherName: '',
  otherFromTime: '',
  otherToTime: '',
};
const messages = (overrides: object) => {
  const result = schema.safeParse({ ...values, ...overrides });
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
};
const other = { hasOtherHours: true, otherFromTime: '17:00', otherToTime: '19:00' };

describe('custom schedule form schema', () => {
  it('should accept one shift, a split shift and a day off', () => {
    expect(messages({})).toEqual([]);
    expect(messages({ rotaIds: [1, 3] })).toEqual([]);
    expect(messages({ type: 'LEAVE', rotaIds: [] })).toEqual([]);
  });

  it('should require hours that do not overlap', () => {
    expect(messages({ rotaIds: [] })).toEqual(['Choose hours.']);
    expect(messages({ rotaIds: [1, 2] })).toEqual(['Hours on the same day cannot overlap.']);
    expect(messages({ ...other, otherName: 'Late', otherFromTime: '11:30' })).toEqual([
      'Hours on the same day cannot overlap.',
    ]);
  });

  it('should require complete other hours, and a name only when they are new', () => {
    expect(messages({ hasOtherHours: true })).toEqual([
      'Enter a start time.',
      'Enter an end time.',
    ]);
    expect(messages({ ...other, otherToTime: '17:00' })).toEqual([
      'End time must be after start time.',
    ]);
    expect(messages(other)).toEqual(['Enter a name for these hours.']);
    expect(messages({ ...other, otherName: 'Late' })).toEqual([]);
    expect(messages({ ...other, otherFromTime: '12:00', otherToTime: '16:00' })).toEqual([]);
  });

  it('should limit the dates', () => {
    expect(messages({ fromDate: '2026-12-21' })).toEqual(["Past days can't be changed."]);
    expect(messages({ fromDate: '2026-12-23' })).toEqual(['Must be on or after the first date.']);
    expect(messages({ toDate: '2028-12-22' })).toEqual(['Choose a date within 366 days.']);
  });

  it('should find a rota by exact times', () => {
    expect(findRotaByTimes(rotas, { fromTime: '11:00', toTime: '15:00' })?.id).toBe(2);
    expect(findRotaByTimes(rotas, { fromTime: '11:00', toTime: '16:00' })).toBeUndefined();
  });
});
