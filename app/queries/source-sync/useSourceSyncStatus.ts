import { useQuery } from '@tanstack/react-query';

import type { GetSourceSyncStatusResponse } from '@/app/api/v1/source-sync/status/types';
import { parseApiError } from '@/app/queries/api-error';

const REFRESH_INTERVAL_MS = 60_000;

async function fetchSourceSyncStatus(): Promise<GetSourceSyncStatusResponse> {
  const response = await fetch('/api/v1/source-sync/status', { credentials: 'same-origin' });

  if (!response.ok) {
    throw await parseApiError(response, 'Could not load the last sync status');
  }

  return response.json() as Promise<GetSourceSyncStatusResponse>;
}

/** The last Source Sync delivery's status, refreshed every minute while the page is open. */
export function useSourceSyncStatusQuery() {
  return useQuery({
    queryKey: ['source-sync', 'status'],
    queryFn: fetchSourceSyncStatus,
    refetchInterval: REFRESH_INTERVAL_MS,
    select: (response) => response.data,
  });
}
