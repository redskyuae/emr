import type { z } from 'zod';

import type { SourceSyncWebhookOutcome } from '@/app/api/lib/modules/source-sync/commands/apply-source-sync-webhook-command';
import type { sourceSyncBatchSchema } from '@/app/api/lib/modules/source-sync/schemas/source-sync-schema';

/** A Source Sync batch as the Source System publishes it: `body` is the batch as a JSON string. */
type SourceSyncBatchMessage = z.input<typeof sourceSyncBatchSchema>;

/**
 * One Ably channel message. Its `data` is a Source Sync batch, published as an object or as its
 * JSON text, and `encoding` says how Ably encoded it (for example `json`).
 */
type AblyChannelMessage = {
  id?: string;
  name?: string;
  clientId?: string;
  encoding?: string;
  timestamp?: number;
  connectionId?: string;
  data: SourceSyncBatchMessage | string;
};

/**
 * POST /api/v1/source-sync/webhook: the JSON bodies an Ably webhook rule sends for channel
 * messages. Batched: `items`, each holding one channel's messages. Single and enveloped: one
 * channel's messages. Not enveloped: the batch itself, with the message details in `X-Ably-*`
 * headers.
 */
export type SourceSyncWebhookRequest =
  | {
      items: {
        source: 'channel.message';
        name?: string;
        serial?: string;
        webhookId?: string;
        timestamp?: number;
        data: { site?: string; channelId?: string; messages: AblyChannelMessage[] };
      }[];
    }
  | {
      source: 'channel.message';
      site?: string;
      appId?: string;
      ruleId?: string;
      channel?: string;
      messages: AblyChannelMessage[];
    }
  | SourceSyncBatchMessage;

/** POST /api/v1/source-sync/webhook: what one Ably webhook request applied. */
export type SourceSyncWebhookResponse = {
  data: SourceSyncWebhookOutcome;
};
