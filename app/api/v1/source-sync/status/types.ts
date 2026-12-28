import type { SourceSyncStatus } from '@/app/api/lib/modules/source-sync/schemas/source-sync-status-schema';

/** `null` when no Source Sync delivery has reached the Tenant yet. */
export type GetSourceSyncStatusResponse = { data: SourceSyncStatus | null };
