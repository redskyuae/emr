'use client';

import { CiCircleAlert, CiCircleCheck, CiCircleMinus } from 'react-icons/ci';

import { useSourceSyncStatusQuery } from '@/app/queries/source-sync/useSourceSyncStatus';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { describeSourceSync } from '../_utils/source-sync-badge';

const TONES = {
  none: { icon: CiCircleMinus, className: 'text-muted-foreground' },
  success: { icon: CiCircleCheck, className: 'border-success/25 bg-success/10 text-success' },
  failed: {
    icon: CiCircleAlert,
    className: 'border-destructive/25 bg-destructive/10 text-destructive',
  },
};

/** How the last data synchronization with the Source System went, and when. */
export function SourceSyncBadge({ timeZone }: { timeZone: string }) {
  const statusQuery = useSourceSyncStatusQuery();

  if (statusQuery.isLoading) return <SourceSyncBadgeSkeleton />;

  // A failed refresh keeps the last known status; without one there is nothing to claim.
  const { tone, label } =
    statusQuery.data === undefined
      ? ({ tone: 'none', label: 'Sync status unavailable' } as const)
      : describeSourceSync(statusQuery.data, timeZone, new Date());
  const { icon: Icon, className } = TONES[tone];

  return (
    <Badge
      variant="outline"
      role="status"
      className={cn('h-auto min-h-6 max-w-full shrink whitespace-normal', className)}
    >
      <Icon aria-hidden="true" />
      {label}
    </Badge>
  );
}

export function SourceSyncBadgeSkeleton() {
  return <Skeleton className="h-6 w-56 rounded-full" aria-label="Loading last sync status" />;
}
