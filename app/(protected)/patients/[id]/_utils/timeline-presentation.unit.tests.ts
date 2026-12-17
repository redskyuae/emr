import { describe, expect, it } from 'vitest';

import { formatTimelineDayLabel, formatTimelineTime } from './timeline-presentation';

describe('Patient Timeline presentation', () => {
  // 23:30 in Abu Dhabi, already 01:00 the next day in India.
  const lateEvening = new Date('2026-12-17T19:30:00Z');

  it("should call a day Today or Yesterday by the Tenant's today", () => {
    expect(formatTimelineDayLabel('2026-12-17', 'Asia/Dubai', lateEvening)).toBe('Today');
    expect(formatTimelineDayLabel('2026-12-17', 'Asia/Kolkata', lateEvening)).toBe('Yesterday');
  });

  it('should show the time of an instant in the Tenant time zone', () => {
    expect(formatTimelineTime('2026-12-17T05:00:00Z', 'Asia/Dubai')).toMatch(/09:00/);
    expect(formatTimelineTime('2026-12-17T05:00:00Z', 'Asia/Kolkata')).toMatch(/10:30/);
  });
});
