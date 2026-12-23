import { useCallback } from 'react';
import { useInfiniteQuery, type InfiniteData } from '@tanstack/react-query';

import type { GetPatientTimelineResponse } from '@/app/api/v1/patients/[id]/timeline/types';
import type {
  TimelineEvent,
  TimelineFeed,
} from '@/app/api/lib/modules/patient-timeline/schemas/patient-timeline-schema';
import { parseApiError } from '@/app/queries/api-error';

// The feed filter is part of the key: a filtered page set is a different list, and
// reusing cached pages across filters would splice unrelated results together.
export const patientTimelineQueryKey = (patientId: number, feed: TimelineFeed) =>
  ['patients', 'detail', patientId, 'timeline', feed] as const;

async function fetchPatientTimeline(
  patientId: number,
  feed: TimelineFeed,
  cursor: string | null
): Promise<GetPatientTimelineResponse> {
  const params = new URLSearchParams({ feed });

  if (cursor) {
    params.set('cursor', cursor);
  }

  const response = await fetch(`/api/v1/patients/${patientId}/timeline?${params.toString()}`, {
    credentials: 'same-origin',
  });

  if (!response.ok) {
    throw await parseApiError(response, 'Could not load the Patient Timeline');
  }

  return response.json() as Promise<GetPatientTimelineResponse>;
}

export type TimelineDayGroup = {
  /** Unique per run: the same day can come back after a day that ends earlier (a clock change). */
  key: string;
  dayKey: string;
  events: TimelineEvent[];
};

// Instants arrive as UTC and are grouped by the day they fall on in the Tenant Time Zone —
// the server sends no local date (ADR 0041). The key is a locale-independent y-m-d so
// grouping never depends on how a locale happens to format a date.
function tenantDayKey(isoInstant: string, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone,
  }).formatToParts(new Date(isoInstant));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));

  return `${values.year}-${values.month}-${values.day}`;
}

// Grouping is derived in `select` rather than a component `useMemo`, so it
// recomputes only when the cached pages actually change.
export function transformPatientTimeline(
  data: InfiniteData<GetPatientTimelineResponse>,
  timeZone: string
): TimelineDayGroup[] {
  const groups: TimelineDayGroup[] = [];
  const runsPerDay = new Map<string, number>();

  for (const page of data.pages) {
    for (const event of page.data) {
      const dayKey = tenantDayKey(event.occurredAt, timeZone);
      const currentGroup = groups.at(-1);

      if (currentGroup?.dayKey === dayKey) {
        currentGroup.events.push(event);
      } else {
        const run = runsPerDay.get(dayKey) ?? 0;
        runsPerDay.set(dayKey, run + 1);
        groups.push({ key: run === 0 ? dayKey : `${dayKey}#${run}`, dayKey, events: [event] });
      }
    }
  }

  return groups;
}

export function usePatientTimelineQuery(patientId: number, feed: TimelineFeed, timeZone: string) {
  const select = useCallback(
    (data: InfiniteData<GetPatientTimelineResponse>) => transformPatientTimeline(data, timeZone),
    [timeZone]
  );

  return useInfiniteQuery({
    queryKey: patientTimelineQueryKey(patientId, feed),
    queryFn: ({ pageParam }) => fetchPatientTimeline(patientId, feed, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.meta.nextCursor,
    select,
  });
}
