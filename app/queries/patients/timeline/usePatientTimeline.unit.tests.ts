import type { InfiniteData } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import type { GetPatientTimelineResponse } from '@/app/api/v1/patients/[id]/timeline/types';

import { transformPatientTimeline } from './usePatientTimeline';

function pages(...occurredAt: string[][]) {
  return {
    pageParams: occurredAt.map(() => null),
    pages: occurredAt.map((page) => ({
      data: page.map((instant, index) => ({ occurredAt: instant, sourceId: index })),
    })),
  } as unknown as InfiniteData<GetPatientTimelineResponse>;
}

describe('transformPatientTimeline', () => {
  it('should group events by the day they fall on in the Tenant time zone, across pages', () => {
    // 21:00Z is still the 17th in UTC but already the 18th in Abu Dhabi.
    const data = pages(['2026-12-17T21:00:00Z'], ['2026-12-17T19:00:00Z', '2026-12-16T09:00:00Z']);

    expect(
      transformPatientTimeline(data, 'Asia/Dubai').map(({ dayKey, events }) => [
        dayKey,
        events.length,
      ])
    ).toEqual([
      ['2026-12-18', 1],
      ['2026-12-17', 1],
      ['2026-12-16', 1],
    ]);
    expect(transformPatientTimeline(data, 'UTC').map(({ dayKey }) => dayKey)).toEqual([
      '2026-12-17',
      '2026-12-16',
    ]);
  });

  it('should give each run of a day its own key when a clock change brings the day back', () => {
    // St. John's went back an hour at 02:31Z on 1 November 2009, so 03:15Z fell back on the 31st.
    const data = pages(['2009-11-01T03:30:00Z', '2009-11-01T03:15:00Z', '2009-11-01T02:30:00Z']);
    const groups = transformPatientTimeline(data, 'America/St_Johns');

    expect(groups.map(({ key, dayKey }) => [key, dayKey])).toEqual([
      ['2009-11-01', '2009-11-01'],
      ['2009-10-31', '2009-10-31'],
      ['2009-11-01#1', '2009-11-01'],
    ]);
  });
});
