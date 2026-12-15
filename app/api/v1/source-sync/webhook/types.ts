import type { SourceSyncWebhookOutcome } from '@/app/api/lib/modules/source-sync/commands/apply-source-sync-webhook-command';

/** POST /api/v1/source-sync/webhook: what one Ably webhook request applied. */
export type SourceSyncWebhookResponse = {
  data: SourceSyncWebhookOutcome;
};
