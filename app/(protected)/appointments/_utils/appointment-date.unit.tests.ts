import { describe, expect, it } from 'vitest';

import {
  fromDateParamToDisplayDate,
  minutesOfDay,
  formatLongDisplayDate,
  isDisplayDate,
  shiftDisplayDate,
  tenantTodayStart,
  todayDisplayDate,
  tomorrowDisplayDate,
} from './appointment-date';

describe('Appointment date utilities', () => {
  it('should format today and tomorrow in display-date format', () => {
    const now = new Date(2026, 9, 13, 12);

    expect(todayDisplayDate(now)).toBe('13-10-2026');
    expect(tomorrowDisplayDate(now)).toBe('14-10-2026');
  });

  it('should advance tomorrow across month and year boundaries', () => {
    expect(tomorrowDisplayDate(new Date(2026, 11, 31, 12))).toBe('01-01-2027');
  });

  it('should derive today and tomorrow from the same Tenant-local calendar date', () => {
    const now = new Date('2026-10-13T02:00:00.000Z');

    expect(todayDisplayDate(now, 'America/Los_Angeles')).toBe('12-10-2026');
    expect(tomorrowDisplayDate(now, 'America/Los_Angeles')).toBe('13-10-2026');
  });

  it('should convert a From Date URL value to the API display-date format', () => {
    expect(fromDateParamToDisplayDate('2026-11-27')).toBe('27-11-2026');
    expect(fromDateParamToDisplayDate('2025-01-05')).toBe('05-01-2025');
  });

  it('should ignore a missing, malformed or impossible From Date URL value', () => {
    expect(fromDateParamToDisplayDate(null)).toBeUndefined();
    expect(fromDateParamToDisplayDate('')).toBeUndefined();
    expect(fromDateParamToDisplayDate('27-11-2026')).toBeUndefined();
    expect(fromDateParamToDisplayDate('2026-02-30')).toBeUndefined();
    expect(fromDateParamToDisplayDate('2026-13-01')).toBeUndefined();
  });
});

describe('Therapist Day View date utilities', () => {
  it('should give minutes since midnight on the Tenant clock', () => {
    // 05:12 UTC is 10:42 in India.
    expect(minutesOfDay(new Date('2026-12-15T05:12:00Z'), 'Asia/Kolkata')).toBe(10 * 60 + 42);
    expect(minutesOfDay(new Date('2026-12-15T23:30:00Z'), 'UTC')).toBe(23 * 60 + 30);
  });

  it('should accept only real calendar dates written DD-MM-YYYY', () => {
    expect(isDisplayDate('13-12-2026')).toBe(true);
    expect(isDisplayDate('31-02-2026')).toBe(false);
    expect(isDisplayDate('2026-12-13')).toBe(false);
    expect(isDisplayDate(null)).toBe(false);
  });

  it('should move a day forward and back across month and year boundaries', () => {
    expect(shiftDisplayDate('31-12-2026', 1)).toBe('01-01-2027');
    expect(shiftDisplayDate('01-03-2028', -1)).toBe('29-02-2028');
  });

  it('should leave a value that is not a date unchanged', () => {
    expect(shiftDisplayDate('not-a-date', 1)).toBe('not-a-date');
    expect(formatLongDisplayDate('not-a-date')).toBe('not-a-date');
  });

  it('should write the day out in full', () => {
    expect(formatLongDisplayDate('13-12-2026')).toBe('Sunday, 13 December 2026');
  });

  it("should start the date picker on the Tenant's today, not the browser's", () => {
    // 23:30 in Abu Dhabi is already the next day in India.
    const lateEvening = new Date('2026-12-17T19:30:00Z');

    expect(tenantTodayStart('Asia/Dubai', lateEvening)).toEqual(new Date(2026, 11, 17));
    expect(tenantTodayStart('Asia/Kolkata', lateEvening)).toEqual(new Date(2026, 11, 18));
  });
});
