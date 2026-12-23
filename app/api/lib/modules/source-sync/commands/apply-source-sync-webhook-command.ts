import type { CommandResult } from '@/app/api/lib/utils/types';
import {
  emptySourceSyncStats,
  processChannelMessages,
  type Settlement,
  type SourceSyncLog,
  type SourceSyncStats,
} from '../queue/source-sync-queue-processor';
import type { SourceSyncWebhookSettings } from '../queue/source-sync-queue-settings';
import {
  validateSourceSyncWebhook,
  type AblyWebhookRequest,
} from '../validator/apply-source-sync-webhook-validator';

/** What one Ably webhook request applied, and how Ably should treat it. */
export type SourceSyncWebhookOutcome = {
  settlement: Settlement;
  messages: number;
  stats: SourceSyncStats;
};

type WebhookRun = {
  log: SourceSyncLog;
  // Names the request in log lines.
  webhookRequest: string;
  // When set (epoch ms), a batch still being applied then stops and the request asks Ably to retry.
  stopApplyingAt?: number;
};

/**
 * Applies the Source System batches an Ably webhook request carries to the configured Tenant,
 * as a queue delivery's are. The request must already be checked as signed by Ably.
 */
export async function applySourceSyncWebhookCommand(
  settings: SourceSyncWebhookSettings,
  request: AblyWebhookRequest,
  { log, webhookRequest, stopApplyingAt }: WebhookRun
): Promise<CommandResult<SourceSyncWebhookOutcome>> {
  const validation = await validateSourceSyncWebhook(settings, request);

  if (!validation.success) return validation;

  const { context, messages } = validation.data;
  const stats = emptySourceSyncStats();
  stats.deliveries = 1;
  const settlement = await processChannelMessages(
    {
      log,
      stats,
      context,
      stopApplyingAt,
      logPayload: settings.logPayload,
      clientFilter: settings.clientFilter,
    },
    { webhookRequest },
    messages
  );

  return { success: true, data: { settlement, messages: messages.length, stats } };
}
