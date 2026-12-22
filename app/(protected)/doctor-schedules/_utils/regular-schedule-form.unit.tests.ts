import { describe, expect, it } from 'vitest';

import { cycleDayOf, type RosterSchedule } from '@/lib/doctor-roster';

import {
  createRegularScheduleFormSchema,
  emptyPattern,
  findRegularSchedule,
  patternWeeks,
  repeatWeekOf,
  setPatternDay,
  toPattern,
  toScheduleDays,
} from './regular-schedule-form';

const schedule: RosterSchedule = {
  doctorId: 1,
  cycleWeeks: 1,
  slotFromDate: '2026-12-01',
  slotToDate: '2026-12-31',
  slotDurationMinutes: 30,
  rotaDetails: [],
  cycleDays: [
    { rotaId: 1, cycleDay: 0 },
    { rotaId: 2, cycleDay: 0 },
    { rotaId: 1, cycleDay: 4 },
  ],
};

describe('regular schedule pattern', () => {
  it('should round-trip a weekly schedule with a split shift', () => {
    const pattern = toPattern(schedule);
    expect(pattern[0]).toEqual([1, 2]);
    expect(pattern[7]).toEqual([1, 2]);
    expect(toScheduleDays(pattern, 1)).toEqual([
      { cycleDay: 0, rotaIds: [1, 2] },
      { cycleDay: 4, rotaIds: [1] },
    ]);
  });

  it('should read rotas without a day as every day', () => {
    const pattern = toPattern({ ...schedule, cycleDays: [{ rotaId: 3, cycleDay: null }] });
    expect(pattern.every((rotaIds) => rotaIds[0] === 3)).toBe(true);
  });

  it('should change both weeks of a weekly pattern and one of a two week pattern', () => {
    expect(toScheduleDays(setPatternDay(emptyPattern(), 9, [5], 1), 2)).toEqual([
      { cycleDay: 2, rotaIds: [5] },
      { cycleDay: 9, rotaIds: [5] },
    ]);
    expect(toScheduleDays(setPatternDay(emptyPattern(), 9, [5], 2), 2)).toEqual([
      { cycleDay: 9, rotaIds: [5] },
    ]);
  });

  it('should repeat the week that holds the first date', () => {
    const date = '2026-12-23';
    const cycleDay = cycleDayOf(date, 2);
    const pattern = setPatternDay(emptyPattern(), cycleDay, [5], 2);
    expect(toScheduleDays(repeatWeekOf(pattern, date), 1)).toEqual([{ cycleDay: 2, rotaIds: [5] }]);
  });

  it('should show weeks in calendar order whatever the cycle day', () => {
    const [first, second] = patternWeeks('2026-12-23', 2);
    expect([first.monday, second.monday]).toEqual(['2026-12-21', '2026-12-28']);
    expect(first.cycleDays[0]).toBe(cycleDayOf('2026-12-21', 2));
    expect([...first.cycleDays, ...second.cycleDays].sort((a, b) => a - b)).toEqual(
      Array.from({ length: 14 }, (_, index) => index)
    );
    expect(patternWeeks('2026-12-23', 1)).toHaveLength(1);
  });

  it('should find the schedule in force, or else the next one', () => {
    const next = { ...schedule, slotFromDate: '2027-01-01', slotToDate: '2027-01-31' };
    expect(findRegularSchedule([next, schedule], 1, '2026-12-15')).toBe(schedule);
    expect(findRegularSchedule([schedule, next], 1, '2027-01-05')).toBe(next);
    expect(findRegularSchedule([schedule], 2, '2026-12-15')).toBeUndefined();
  });
});

describe('regular schedule form schema', () => {
  const schema = createRegularScheduleFormSchema('2026-12-22');
  const values = {
    doctorId: '1',
    cycleWeeks: 1,
    slotFromDate: '2026-12-22',
    slotToDate: '2026-12-31',
    slotDurationMinutes: '30',
    pattern: toPattern(schedule),
  };
  const messages = (overrides: object) => {
    const result = schema.safeParse({ ...values, ...overrides });
    return result.success ? [] : result.error.issues.map((issue) => issue.message);
  };

  it('should accept a complete form and explain what is missing', () => {
    expect(messages({})).toEqual([]);
    expect(messages({ doctorId: '' })).toEqual(['Choose a Doctor.']);
    expect(messages({ slotToDate: '' })).toEqual(['Choose a date.']);
    expect(messages({ slotFromDate: '2026-12-21' })).toEqual(["Past days can't be changed."]);
    expect(messages({ slotFromDate: '2027-01-01' })).toEqual([
      'Must be on or after the first date.',
    ]);
    expect(messages({ pattern: emptyPattern() })).toEqual(['Choose hours for at least one day.']);
  });
});
