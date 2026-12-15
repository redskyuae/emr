import { describe, expect, it } from 'vitest';

import {
  formatLongDisplayDate,
  isDisplayDate,
  shiftDisplayDate,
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
});

describe('Therapist Day View date utilities', () => {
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
});
