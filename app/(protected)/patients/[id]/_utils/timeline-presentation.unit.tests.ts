import { afterEach, describe, expect, it } from 'vitest';

import { formatTimelineDayLabel, formatTimelineTime } from './timeline-presentation';

const browserZone = process.env.TZ;

describe('Patient Timeline presentation', () => {
  // 23:30 in Abu Dhabi, already 01:00 the next day in India.
  const lateEvening = new Date('2026-12-17T19:30:00Z');

  afterEach(() => {
    process.env.TZ = browserZone;
  });

  it("should call a day Today or Yesterday by the Tenant's today", () => {
    expect(formatTimelineDayLabel('2026-12-17', 'Asia/Dubai', lateEvening)).toBe('Today');
    expect(formatTimelineDayLabel('2026-12-17', 'Asia/Kolkata', lateEvening)).toBe('Yesterday');
  });

  it("should show an older Tenant day even when the browser's time zone skipped it", () => {
    // Samoa skipped 30 December 2011, but a UTC Tenant still has that day.
    process.env.TZ = 'Pacific/Apia';
    const expected = new Date(Date.UTC(2011, 11, 30)).toLocaleDateString(undefined, {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });

    expect(formatTimelineDayLabel('2011-12-30', 'UTC', lateEvening)).toBe(expected);
  });

  it('should show the time of an instant in the Tenant time zone', () => {
    // Compared with the same wall-clock time in UTC, so the check holds in any locale.
    expect(formatTimelineTime('2026-12-17T05:00:00Z', 'Asia/Dubai')).toBe(
      formatTimelineTime('2026-12-17T09:00:00Z', 'UTC')
    );
    expect(formatTimelineTime('2026-12-17T05:00:00Z', 'Asia/Kolkata')).toBe(
      formatTimelineTime('2026-12-17T10:30:00Z', 'UTC')
    );
  });
});
