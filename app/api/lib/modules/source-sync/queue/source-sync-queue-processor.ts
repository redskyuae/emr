import type { Channel, ConsumeMessage } from 'amqplib';

import { sourceSyncBatchSchema, type SourceSyncContext } from '../schemas/source-sync-schema';
import { decodeAblyQueueDelivery, settlementFor } from './ably-queue-delivery';
import { recordSourceSyncOutcome } from './record-source-sync-outcome';
import { handleSourceSyncRecord } from './source-sync-record-handler';

/** What to tell the queue about a delivery. */
export type Settlement = Parameters<typeof settlementFor>[0][number];

type RecordLog = Awaited<ReturnType<typeof handleSourceSyncRecord>>[number];

/** Writes one structured log line. */
export type SourceSyncLog = (record: Record<string, unknown>) => void;

// The most of an undecodable body that payload logging prints.
const MAX_LOGGED_BODY = 4_000;

const emptyCounts = () => ({
  created: 0,
  updated: 0,
  removed: 0,
  skipped: 0,
  parked: 0,
  failed: 0,
});

/** Running totals of what Source Sync applied. */
export type SourceSyncStats = ReturnType<typeof emptySourceSyncStats>;

export function emptySourceSyncStats() {
  return {
    deliveries: 0,
    batches: 0,
    patients: emptyCounts(),
    visits: emptyCounts(),
    treatments: emptyCounts(),
    treatmentSessions: emptyCounts(),
    consultations: emptyCounts(),
    // Parked records applied because what they waited for arrived.
    released: emptyCounts(),
  };
}

// Which running total a record's own line counts in, by batch type.
const STATS_KEY = {
  patients: 'patients',
  visits: 'visits',
  treatments: 'treatments',
  'treatment-sessions': 'treatmentSessions',
  consultations: 'consultations',
} as const;

/** What processing a delivery needs: the Tenant, the batch filter, and where to log and count. */
export type SourceSyncQueueOptions = {
  context: SourceSyncContext;
  clientFilter: string | undefined;
  logPayload: boolean;
  log: SourceSyncLog;
  stats: SourceSyncStats;
  /**
   * When set (epoch ms), a batch still being applied then stops before its next record and its
   * delivery is requeued; records already applied are skipped when it comes back.
   */
  stopApplyingAt?: number;
};

/** Message data published as a JSON string arrives as text; published as an object, parsed. */
function parseData(data: unknown) {
  if (typeof data !== 'string') return data;

  try {
    return JSON.parse(data) as unknown;
  } catch {
    return data;
  }
}

/** What one record's lines mean for the delivery holding it. */
function recordSettlement(line: RecordLog): Settlement {
  if (line.outcome !== 'failed') return 'ack';
  if (line.retryable) return 'requeue';
  // A released record that still fails stays parked for the next time what it waits for
  // syncs; only the record the batch itself carried goes to the dead letter queue.
  return line.releasedBy === undefined ? 'dead-letter' : 'ack';
}

/** Names the delivery in log lines: a queue delivery's tag, or a webhook request's id. */
type DeliveryRef = { deliveryTag: number } | { webhookRequest: string };

async function processBatch(
  options: SourceSyncQueueOptions,
  ref: DeliveryRef,
  data: unknown
): Promise<Settlement[]> {
  const { log, stats, context, clientFilter } = options;
  const parsed = sourceSyncBatchSchema.safeParse(parseData(data));

  if (!parsed.success) {
    log({
      level: 'error',
      event: 'batch',
      ...ref,
      settlement: 'dead-letter',
      errors: parsed.error.issues.map((issue) => issue.message),
    });
    return ['dead-letter'];
  }

  const batch = parsed.data;
  const summary = {
    event: 'batch',
    ...ref,
    type: batch.type,
    client: batch.client,
    batchId: batch.batchId,
    mode: batch.mode,
    dryRun: batch.dryRun,
    records: batch.records.length,
  };

  if (options.logPayload) {
    log({ level: 'info', event: 'payload', ...ref, records: batch.records });
  }

  if (clientFilter && batch.client !== clientFilter) {
    log({
      ...summary,
      level: 'error',
      settlement: 'dead-letter',
      errors: [`Batch is from client ${batch.client}, not ${clientFilter}.`],
    });
    return ['dead-letter'];
  }

  if (batch.dryRun) {
    log({ ...summary, level: 'info', settlement: 'ack', note: 'dry run: nothing applied' });
    return ['ack'];
  }

  stats.batches += 1;
  const outcomes = emptyCounts();
  const released = emptyCounts();
  const settlements: Settlement[] = [];

  // One record at a time, in batch order, so two versions of one record never race.
  for (const [index, record] of batch.records.entries()) {
    if (options.stopApplyingAt !== undefined && Date.now() >= options.stopApplyingAt) {
      log({
        ...summary,
        level: 'error',
        settlement: 'requeue',
        applied: index,
        note: 'time ran out: requeued, applied records are skipped when it comes back',
      });
      return [...settlements, 'requeue'];
    }

    for (const line of await handleSourceSyncRecord(batch.type, record, context)) {
      const counts = line.releasedBy === undefined ? outcomes : released;
      counts[line.outcome] += 1;
      stats[line.releasedBy !== undefined ? 'released' : STATS_KEY[batch.type]][line.outcome] += 1;
      settlements.push(recordSettlement(line));

      if (line.outcome === 'failed') {
        log({ event: 'record', ...ref, batchId: batch.batchId, ...line });
      }
    }
  }

  const settlement = settlementFor(settlements);
  log({
    ...summary,
    level: settlement === 'ack' ? 'info' : 'error',
    settlement,
    outcomes,
    ...(batch.type === 'patients' || batch.type === 'visits' || batch.type === 'treatments'
      ? { released }
      : {}),
  });

  return settlements;
}

/**
 * Applies every batch in one queue delivery and says how to settle it. It does not settle the
 * delivery itself: the worker waits before requeueing, and a scheduled drain stops instead.
 */
export async function processQueueDelivery(
  options: SourceSyncQueueOptions,
  delivery: ConsumeMessage
): Promise<Settlement> {
  const { log } = options;
  const deliveryTag = delivery.fields.deliveryTag;
  const headers = Object.keys(delivery.properties.headers ?? {});
  const enveloped = !headers.some((name) => name.toLowerCase() === 'x-ably-envelope-source');

  options.stats.deliveries += 1;
  log({
    level: 'info',
    event: 'received',
    deliveryTag,
    bytes: delivery.content.length,
    format: enveloped ? 'enveloped' : 'plain',
    redelivered: delivery.fields.redelivered,
  });

  const decoded = await decodeAblyQueueDelivery(delivery);

  if (!decoded.success) {
    log({
      level: 'error',
      event: 'delivery',
      deliveryTag,
      settlement: 'dead-letter',
      error: decoded.error,
      ...(options.logPayload
        ? { body: delivery.content.toString('utf8').slice(0, MAX_LOGGED_BODY), headers }
        : {}),
    });
    await recordSourceSyncOutcome(options.context.tenantId, 'dead-letter', log);
    return 'dead-letter';
  }

  return processChannelMessages(options, { deliveryTag }, decoded.messages);
}

/**
 * Applies the batch each decoded Ably message carries, in order, and says how the delivery
 * holding them should be settled: by a queue, or by the answer to an Ably webhook request.
 * It also records how the delivery went, for the last sync status shown to users.
 */
export async function processChannelMessages(
  options: SourceSyncQueueOptions,
  ref: DeliveryRef,
  messages: { data?: unknown }[]
): Promise<Settlement> {
  const settlements: Settlement[] = [];

  for (const message of messages) {
    settlements.push(...(await processBatch(options, ref, message.data)));
  }

  const settlement = settlementFor(settlements);
  await recordSourceSyncOutcome(options.context.tenantId, settlement, options.log);

  return settlement;
}

/** Acknowledges, dead-letters or requeues a delivery. */
export function settleDelivery(
  channel: Channel,
  delivery: ConsumeMessage,
  settlement: Settlement,
  log: SourceSyncLog
) {
  try {
    if (settlement === 'ack') channel.ack(delivery);
    else channel.nack(delivery, false, settlement === 'requeue');
  } catch (error) {
    // The channel closed while the batch was being applied. Ably redelivers it on the next
    // connection, and each record's source version makes applying it again a no-op.
    const message = error instanceof Error ? error.message : String(error);
    log({ level: 'error', event: 'settle', settlement, error: message });
  }
}
