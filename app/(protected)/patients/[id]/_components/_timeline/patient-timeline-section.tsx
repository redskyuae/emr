'use client';

import { useCallback } from 'react';
import { useTenantTimeZone } from '@/app/queries/identity-access/useCurrentUser';
import { useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useQueryState } from 'nuqs';
import { CiCircleAlert } from 'react-icons/ci';
import { PiClockCounterClockwiseDuotone, PiMagnifyingGlassDuotone } from 'react-icons/pi';

import {
  TIMELINE_FEEDS,
  type TimelineFeed,
} from '@/app/api/lib/modules/patient-timeline/schemas/patient-timeline-schema';
import type { GetPatientTimelineResponse } from '@/app/api/v1/patients/[id]/timeline/types';
import { getApiErrorMessage } from '@/app/queries/api-error';
import {
  patientTimelineQueryKey,
  usePatientTimelineQuery,
} from '@/app/queries/patients/timeline/usePatientTimeline';
import { EmptyState } from '@/components/app/empty-state';
import { SkeletonCrossfade } from '@/components/app/skeleton-crossfade';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';
import { captureAnalyticsEvent } from '@/lib/analytics/analytics-client';

import { TimelineDayGroupSection } from './timeline-day-group';
import { TimelineFilterChips } from './timeline-filter-chips';
import { TimelineLoadMore } from './timeline-load-more';

function parseFeed(value: string | null): TimelineFeed {
  return TIMELINE_FEEDS.includes(value as TimelineFeed) ? (value as TimelineFeed) : 'all';
}

// Mirrors the loaded feed: sticky day headings over cards of icon, title, context and time.
export function TimelineSkeleton() {
  return (
    <div className="space-y-4" aria-label="Loading Patient Timeline">
      {[0, 1, 2].map((group) => (
        <div key={group} className="space-y-2">
          <div className="py-1.5">
            <Skeleton className="h-3 w-24" />
          </div>
          <ul className="space-y-2">
            {[0, 1].map((entry) => (
              <li key={entry} className="bg-card rounded-xl border p-3">
                <div className="flex items-start gap-3">
                  <Skeleton className="mt-0.5 size-8 shrink-0 rounded-full" />
                  <div className="flex-1 space-y-1.5 py-0.5">
                    <Skeleton className="h-4 w-48" />
                    <Skeleton className="h-3 w-32" />
                  </div>
                  <Skeleton className="h-3 w-10" />
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

export function PatientTimelineSection({ patientId }: { patientId: number }) {
  const timeZone = useTenantTimeZone();
  const [feedParam, setFeedParam] = useQueryState('feed');
  const feed = parseFeed(feedParam);
  const timelineQuery = usePatientTimelineQuery(patientId, feed, timeZone);
  const queryClient = useQueryClient();

  const { fetchNextPage, hasNextPage, isFetchingNextPage } = timelineQuery;
  const onLoadMore = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) {
      void fetchNextPage().then((result) => {
        const pages = queryClient.getQueryData<InfiniteData<GetPatientTimelineResponse>>(
          patientTimelineQueryKey(patientId, feed)
        )?.pages.length;

        if (!result.isError && pages) {
          captureAnalyticsEvent('patient_timeline_more_loaded', { pages_loaded: pages });
        }
      });
    }
  }, [feed, fetchNextPage, hasNextPage, isFetchingNextPage, patientId, queryClient]);

  const handleFeedChange = (nextFeed: TimelineFeed) => {
    // `all` is the default, so it is cleared from the URL rather than pinned.
    void setFeedParam(nextFeed === 'all' ? null : nextFeed);

    if (nextFeed !== feed) {
      captureAnalyticsEvent('patient_timeline_filtered', { feed: nextFeed });
    }
  };

  const groups = timelineQuery.data ?? [];
  const loadedCount = groups.reduce((total, group) => total + group.events.length, 0);

  return (
    <div className="space-y-4">
      <TimelineFilterChips feed={feed} onFeedChange={handleFeedChange} />

      {timelineQuery.isError ? (
        <Alert variant="destructive">
          <CiCircleAlert className="size-4" />
          <AlertTitle>Could not load the Timeline</AlertTitle>
          <AlertDescription>{getApiErrorMessage(timelineQuery.error)}</AlertDescription>
        </Alert>
      ) : null}

      {/* A failed "load more" keeps the pages already loaded on screen under the error. */}
      {timelineQuery.isError && loadedCount === 0 ? null : (
        <SkeletonCrossfade isLoading={timelineQuery.isLoading} skeleton={<TimelineSkeleton />}>
          {loadedCount === 0 ? (
            feed === 'all' ? (
              <EmptyState
                tone="teal"
                title="Nothing to show yet"
                icon={PiClockCounterClockwiseDuotone}
                description="This Patient has no recorded activity."
              />
            ) : (
              <EmptyState
                tone="neutral"
                title="No results found"
                icon={PiMagnifyingGlassDuotone}
                description="No activity matches this filter."
              />
            )
          ) : (
            <div className="space-y-4">
              {groups.map((group) => (
                <TimelineDayGroupSection key={group.dayKey} group={group} patientId={patientId} />
              ))}

              <TimelineLoadMore
                hasNextPage={hasNextPage}
                isFetchingNextPage={isFetchingNextPage}
                loadedCount={loadedCount}
                onLoadMore={onLoadMore}
              />
            </div>
          )}
        </SkeletonCrossfade>
      )}
    </div>
  );
}
