import { describe, expect, it } from 'vitest';

import {
  addDays,
  cycleDayOf,
  daysBetween,
  isWithinShifts,
  resolveDoctorDay,
  shiftsOverlap,
  startOfWeek,
  type RosterCustomSchedule,
  type RosterSchedule,
} from './doctor-roster';

const morning = { rotaId: 1, rotaName: 'Morning', fromTime: '08:00', toTime: '15:00' };
const evening = { rotaId: 2, rotaName: 'Evening', fromTime: '16:00', toTime: '20:00' };

// Monday 7 to Sunday 20 December 2026.
const schedule: RosterSchedule = {
  doctorId: 1,
  cycleWeeks: 1,
  slotFromDate: '2026-12-07',
  slotToDate: '2026-12-20',
  slotDurationMinutes: 15,
  rotaDetails: [morning, evening],
  cycleDays: [
    { rotaId: 1, cycleDay: 0 },
    { rotaId: 2, cycleDay: 2 },
    { rotaId: 1, cycleDay: 2 },
  ],
};
const leave: RosterCustomSchedule = {
  type: 'LEAVE',
  doctorId: 1,
  fromDate: '2026-12-14',
  toDate: '2026-12-15',
  rotaDetails: [],
};

function day(date: string, overrides: Partial<Parameters<typeof resolveDoctorDay>[0]> = {}) {
  return resolveDoctorDay({
    date,
    doctorId: 1,
    schedules: [schedule],
    customSchedules: [],
    ...overrides,
  });
}

describe('doctor roster dates', () => {
  it('should add and count days across a month and year end', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(daysBetween('2026-12-30', '2027-01-02')).toBe(3);
  });

  it('should count cycle days from a Monday, before and after the anchor', () => {
    expect(cycleDayOf('2026-12-07', 1)).toBe(0);
    expect(cycleDayOf('2026-12-13', 1)).toBe(6);
    expect(cycleDayOf('2023-12-31', 2)).toBe(13);
    expect(cycleDayOf('2024-01-08', 2)).toBe(7);
    expect(cycleDayOf('2024-01-15', 2)).toBe(0);
  });

  it('should find the Monday of a week', () => {
    expect(startOfWeek('2026-12-13')).toBe('2026-12-07');
    expect(startOfWeek('2026-12-07')).toBe('2026-12-07');
  });
});

describe('resolveDoctorDay', () => {
  it('should give the hours of the weekday with their slot duration', () => {
    expect(day('2026-12-07').plan).toEqual({
      kind: 'HOURS',
      shifts: [{ ...morning, slotDurationMinutes: 15 }],
    });
  });

  it('should order a split shift by start time', () => {
    expect(day('2026-12-09').plan.shifts.map((shift) => shift.rotaName)).toEqual([
      'Morning',
      'Evening',
    ]);
  });

  it('should be a Week Off on a day left out of the pattern', () => {
    expect(day('2026-12-08').plan).toEqual({ kind: 'WEEK_OFF', shifts: [] });
  });

  it('should be unscheduled outside the Regular Schedule or for another Doctor', () => {
    expect(day('2026-12-21').plan.kind).toBe('UNSCHEDULED');
    expect(day('2026-12-07', { doctorId: 2 }).plan.kind).toBe('UNSCHEDULED');
  });

  it('should work every day when a rota has no cycle day', () => {
    const everyDay = { ...schedule, cycleDays: [{ rotaId: 1, cycleDay: null }] };
    expect(day('2026-12-13', { schedules: [everyDay] }).plan.kind).toBe('HOURS');
  });

  it('should alternate weeks in a two week pattern', () => {
    const twoWeeks = {
      ...schedule,
      cycleWeeks: 2,
      cycleDays: [{ rotaId: 1, cycleDay: cycleDayOf('2026-12-07', 2) }],
    };
    expect(day('2026-12-07', { schedules: [twoWeeks] }).plan.kind).toBe('HOURS');
    expect(day('2026-12-14', { schedules: [twoWeeks] }).plan.kind).toBe('WEEK_OFF');
  });

  it('should let a Custom Schedule win and still report the regular day', () => {
    const result = day('2026-12-14', { customSchedules: [leave] });
    expect(result.plan).toEqual({ kind: 'LEAVE', shifts: [] });
    expect(result.regular.kind).toBe('HOURS');
    expect(result.custom).toBe(leave);
    expect(day('2026-12-16', { customSchedules: [leave] }).custom).toBeNull();
  });

  it('should give custom hours the slot duration of the Regular Schedule', () => {
    const custom = { ...leave, type: 'HOURS' as const, rotaDetails: [evening] };
    expect(day('2026-12-14', { customSchedules: [custom] }).plan.shifts).toEqual([
      { ...evening, slotDurationMinutes: 15 },
    ]);
  });

  it('should give custom hours 30 minute slots where there is no Regular Schedule', () => {
    const custom = { ...leave, type: 'HOURS' as const, rotaDetails: [evening] };
    expect(
      day('2026-12-14', { schedules: [], customSchedules: [custom] }).plan.shifts[0]
    ).toMatchObject({ slotDurationMinutes: 30 });
  });
});

describe('shift checks', () => {
  it('should only accept a window that fits in one shift', () => {
    const { plan } = day('2026-12-09');
    expect(isWithinShifts(plan, '08:00', '15:00')).toBe(true);
    expect(isWithinShifts(plan, '14:30', '15:30')).toBe(false);
  });

  it('should see overlapping shifts but not touching ones', () => {
    expect(shiftsOverlap([evening, morning])).toBe(false);
    expect(shiftsOverlap([{ ...evening, fromTime: '15:00' }, morning])).toBe(false);
    expect(shiftsOverlap([{ ...evening, fromTime: '14:00' }, morning])).toBe(true);
  });
});
