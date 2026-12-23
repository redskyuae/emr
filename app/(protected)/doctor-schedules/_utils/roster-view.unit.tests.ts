import { describe, expect, it } from 'vitest';

import type { DoctorDayPlan, RosterCustomSchedule, RosterSchedule } from '@/lib/doctor-roster';

import {
  barSlice,
  coverGaps,
  datesBetween,
  datesOfMonth,
  formatCompactRange,
  formatGaps,
  formatHours,
  formatPeriod,
  isDateOnly,
  isSamePlan,
  openingHours,
  plannedHours,
  planLabel,
  planTone,
  scheduleImpact,
  shiftMonth,
} from './roster-view';

const hours = (...times: [string, string][]): DoctorDayPlan => ({
  kind: 'HOURS',
  shifts: times.map(([fromTime, toTime], index) => ({
    rotaId: index + 1,
    toTime,
    fromTime,
    rotaName: 'Rota',
    slotDurationMinutes: 30,
  })),
});
const off: DoctorDayPlan = { kind: 'WEEK_OFF', shifts: [] };
const opening = { from: 8 * 60, to: 22 * 60 };

describe('roster labels', () => {
  it('should format hours on a 12 hour clock', () => {
    expect(formatHours({ fromTime: '08:00', toTime: '15:30' })).toBe('8 AM – 3:30 PM');
    expect(formatHours({ fromTime: '00:00', toTime: '12:00' })).toBe('12 AM – 12 PM');
  });

  it('should name AM or PM once when both ends share it', () => {
    expect(formatCompactRange({ from: 480, to: 600 })).toBe('8–10\u00a0AM');
    expect(formatCompactRange({ from: 600, to: 840 })).toBe('10\u00a0AM–2\u00a0PM');
  });

  it('should show one date once and a period with both ends', () => {
    expect(formatPeriod('2026-12-31', '2026-12-31')).toMatch(/^Thu,? 31 Dec$/);
    expect(formatPeriod('2026-12-30', '2026-12-31')).toContain(' to ');
  });

  it('should label and colour each kind of day', () => {
    expect(planLabel(hours(['08:00', '12:00'], ['16:00', '20:00']))).toBe(
      '8 AM – 12 PM, 4 PM – 8 PM'
    );
    expect(planTone(hours(['08:00', '16:00']))).toBe('morning');
    expect(planTone(hours(['10:00', '22:00']))).toBe('day');
    expect(planTone(hours(['14:00', '22:00']))).toBe('evening');
    expect(planTone(hours(['08:00', '12:00'], ['16:00', '20:00']))).toBe('day');
    expect([planTone(off), planLabel(off)]).toEqual(['off', 'Week off']);
    expect(planTone({ kind: 'LEAVE', shifts: [] })).toBe('leave');
    expect(planLabel({ kind: 'UNSCHEDULED', shifts: [] })).toBe('Not scheduled');
  });

  it('should compare plans by hours, not by rota', () => {
    expect(isSamePlan(hours(['08:00', '15:00']), hours(['08:00', '15:00']))).toBe(true);
    expect(isSamePlan(hours(['08:00', '15:00']), hours(['08:00', '16:00']))).toBe(false);
    expect(isSamePlan(off, { kind: 'LEAVE', shifts: [] })).toBe(false);
  });
});

describe('roster dates', () => {
  it('should list the dates of a period and a month', () => {
    expect(datesBetween('2026-12-31', '2027-01-01')).toEqual(['2026-12-31', '2027-01-01']);
    expect(datesBetween('2026-12-31', '2026-12-30')).toEqual([]);
    expect(datesBetween('2026-01-01', '2036-01-01')).toHaveLength(400);
    expect(datesOfMonth('2028-02-14')).toHaveLength(29);
  });

  it('should move by whole months', () => {
    expect(shiftMonth('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftMonth('2027-01-15', -1)).toBe('2026-12-01');
  });

  it('should reject text that is not a date', () => {
    expect(isDateOnly('2026-12-31')).toBe(true);
    expect(isDateOnly('2026-13-31')).toBe(false);
    expect(isDateOnly('')).toBe(false);
  });
});

describe('cover', () => {
  it('should count overlapping hours once', () => {
    expect(plannedHours([hours(['08:00', '12:00'], ['10:00', '13:30']), off])).toBe(5.5);
  });

  it('should find gaps at the start, in the middle and at the end', () => {
    const gaps = coverGaps([hours(['10:00', '12:00']), hours(['14:00', '20:00'])], opening);
    expect(formatGaps(gaps)).toBe('8 AM – 10 AM, 12 PM – 2 PM, 8 PM – 10 PM');
    expect(coverGaps([hours(['08:00', '15:00']), hours(['15:00', '22:00'])], opening)).toEqual([]);
    expect(coverGaps([off], opening)).toEqual([opening]);
  });

  it('should ignore hours outside the opening hours', () => {
    expect(coverGaps([hours(['06:00', '23:00'])], opening)).toEqual([]);
    expect(coverGaps([hours(['22:00', '23:00'])], opening)).toEqual([opening]);
  });

  it('should place a range on the bar and clip it', () => {
    expect(barSlice({ from: 6 * 60, to: 15 * 60 }, opening)).toEqual({ left: '0%', width: '50%' });
  });
});

describe('scheduleImpact', () => {
  const schedule: RosterSchedule = {
    doctorId: 1,
    cycleWeeks: 1,
    slotFromDate: '2026-12-01',
    slotToDate: '2026-12-31',
    slotDurationMinutes: 30,
    cycleDays: [{ rotaId: 1, cycleDay: null }],
    rotaDetails: [{ rotaId: 1, rotaName: 'Long', fromTime: '08:00', toTime: '20:00' }],
  };
  const leave: RosterCustomSchedule = {
    type: 'LEAVE',
    doctorId: 1,
    fromDate: '2026-12-10',
    toDate: '2026-12-10',
    rotaDetails: [],
  };
  const before = { schedules: [schedule], customSchedules: [] };
  const appointment = (slotDate: string, startTime = '09:00') => ({
    doctorId: 1,
    slotDate,
    startTime,
    endTime: '21:00' < startTime ? '23:59' : '09:30',
  });

  it('should list newly affected Appointments and days with less cover', () => {
    const booked = [
      appointment('2026-12-10'),
      appointment('2026-12-11'),
      appointment('2026-12-10', '22:00'),
    ];
    const impact = scheduleImpact({
      before,
      after: { ...before, customSchedules: [leave] },
      dates: ['2026-12-10'],
      period: { fromDate: '2026-12-10', toDate: '2026-12-10' },
      opening: openingHours([schedule]),
      doctorIds: [1],
      appointments: booked,
    });
    expect(impact.toReschedule).toEqual([booked[0]]);
    expect(impact.lessCover).toEqual([{ date: '2026-12-10', gaps: [{ from: 480, to: 1200 }] }]);
  });

  it('should list Appointments after the last previewed date, but not after the period', () => {
    const inPeriod = appointment('2026-12-20');
    const impact = scheduleImpact({
      before,
      after: { schedules: [], customSchedules: [] },
      dates: ['2026-12-10'],
      period: { fromDate: '2026-12-10', toDate: '2026-12-20' },
      opening: null,
      doctorIds: [1],
      appointments: [appointment('2026-12-09'), inPeriod, appointment('2026-12-21')],
    });
    expect(impact.toReschedule).toEqual([inPeriod]);
  });

  it('should report nothing when nothing changes', () => {
    expect(
      scheduleImpact({
        before,
        after: before,
        dates: ['2026-12-10'],
        period: { fromDate: '2026-12-10', toDate: '2026-12-10' },
        opening: null,
        doctorIds: [1],
        appointments: [appointment('2026-12-10')],
      })
    ).toEqual({ toReschedule: [], lessCover: [] });
    expect(openingHours([])).toBeNull();
  });
});
