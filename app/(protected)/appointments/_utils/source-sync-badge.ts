import type { SourceSyncStatus } from '@/app/api/lib/modules/source-sync/schemas/source-sync-status-schema';
import { todayDisplayDate } from './appointment-date';

/** The status as the API sends it: times arrive as ISO text. */
type SyncStatus = {
  lastOutcome: SourceSyncStatus['lastOutcome'];
  lastSyncedOn: Date | string;
  lastSucceededOn: Date | string | null;
};

/** `Today, 10:42`, or `23 Dec 2026, 10:42` for an earlier day, on the Tenant's clock. */
function formatSyncTime(value: Date | string, timeZone: string, now: Date) {
  const date = new Date(value);
  const time = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).format(date);

  if (todayDisplayDate(date, timeZone) === todayDisplayDate(now, timeZone)) return `Today, ${time}`;

  const day = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone,
  }).format(date);

  return `${day}, ${time}`;
}

export function describeSourceSync(status: SyncStatus | null, timeZone: string, now: Date) {
  if (!status) return { tone: 'none', label: 'Not synced yet' } as const;

  const syncedOn = formatSyncTime(status.lastSyncedOn, timeZone, now);

  if (status.lastOutcome === 'SUCCEEDED') {
    return { tone: 'success', label: `Last sync succeeded · ${syncedOn}` } as const;
  }

  const lastSuccess = status.lastSucceededOn
    ? ` · Last success ${formatSyncTime(status.lastSucceededOn, timeZone, now)}`
    : '';

  return { tone: 'failed', label: `Last sync failed · ${syncedOn}${lastSuccess}` } as const;
}
