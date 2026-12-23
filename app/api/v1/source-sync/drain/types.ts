import type { SourceSyncDrainOutcome } from '@/app/api/lib/modules/source-sync/commands/drain-source-sync-queue-command';

/** GET /api/v1/source-sync/drain: what the scheduled drain applied. */
export type SourceSyncDrainResponse = {
  data: SourceSyncDrainOutcome;
};
