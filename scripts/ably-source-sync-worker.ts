/**
 * Source Sync worker: a long-running process that takes Patient and Visit changes from the
 * Source System's Ably Queue over AMQP and applies them to one Tenant. Ably keeps each message
 * in the queue until the worker settles it, so nothing published while the worker is down is
 * lost (within the queue's TTL). It holds a connection open, so run it on a host that stays up
 * (a VM, container or worker service), not on Vercel.
 *
 *   bun run sync:source
 *
 * Each Ably message is one batch: a wrapper naming the record type (patients, visits,
 * treatments, treatment-sessions or consultations) whose body holds up to a few dozen records.
 * A Visit whose Patient has not arrived yet is parked and applied as soon as Patient Sync brings
 * the Patient in; a consultation whose Visit has not arrived waits the same way for Visit Sync.
 *
 * Environment:
 *   ABLY_API_KEY             Ably API key allowed to consume the queue (required)
 *   ABLY_QUEUE_ENDPOINT      The queue's AMQP endpoint from the Ably dashboard, e.g.
 *                            "amqps://eu-west-1-a-queue.ably.io:5671/shared", or its host (required)
 *   ABLY_SYNC_QUEUE          Queue name, "<appId>:<queue>" (required)
 *   SOURCE_SYNC_TENANT_ID    Tenant the Patients and Visits belong to (required)
 *   SOURCE_SYNC_CLIENT       Only apply batches whose wrapper names this client (optional)
 *   SOURCE_SYNC_LOG_PAYLOAD  "true" also prints every batch's full content, Patient details
 *                            included, to check what the Source System sends. Local debugging
 *                            only: never turn it on in production (optional; default: off)
 *   DATABASE_URL             The EMR database
 */
import * as amqp from 'amqplib';

import {
  emptySourceSyncStats,
  processQueueDelivery,
  settleDelivery,
} from '../app/api/lib/modules/source-sync/queue/source-sync-queue-processor';
import { readSourceSyncQueueSettings } from '../app/api/lib/modules/source-sync/queue/source-sync-queue-settings';
import { describeError } from '../app/api/lib/utils/db-errors';
import { tenantRepository } from '../app/api/lib/modules/tenant/repository/tenant-repository';

// A retryable failure (usually the database being unreachable) waits this long before its
// message goes back to the queue, so the worker does not spin on it.
const RETRY_DELAY_MS = 5_000;

// How often the worker prints its running totals, so a quiet log still shows it is alive.
const STATS_INTERVAL_MS = 60_000;

function log(record: Record<string, unknown>) {
  const line = JSON.stringify({ at: new Date().toISOString(), worker: 'source-sync', ...record });
  if (record.level === 'error') console.error(line);
  else console.log(line);
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

const settings = readSourceSyncQueueSettings();
const { queueName, tenantId, clientFilter, logPayload, credentials, endpoint } = settings;

const tenant = await tenantRepository.getTenantById(tenantId);
if (!tenant) throw new Error(`Tenant ${tenantId} was not found`);
const context = { tenantId: tenant.id, timeZone: tenant.timeZone };

let stopping = false;
let inFlight = Promise.resolve();
let consumer: { channel: amqp.Channel; consumerTag: string } | null = null;

const stats = emptySourceSyncStats();
const options = { context, clientFilter, logPayload, log, stats };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function processDelivery(channel: amqp.Channel, delivery: amqp.ConsumeMessage) {
  const settlement = await processQueueDelivery(options, delivery);
  if (settlement === 'requeue') await sleep(RETRY_DELAY_MS);
  settleDelivery(channel, delivery, settlement, log);
}

let connectionDown = false;

// Reconnecting covers a lost connection, but not a consumer Ably cancelled or a channel closed
// on its own: the worker would stay up without consuming. It exits instead, once the batch in
// hand is settled, so the supervisor starts a fresh one.
async function exitForRestart(reason: string) {
  if (stopping) return;
  stopping = true;
  log({ level: 'error', event: 'restart', reason });
  await inFlight;
  process.exit(1);
}

// How long a channel close waits for its connection to report going down, which hands the
// close to reconnection instead.
const CHANNEL_CLOSE_GRACE_MS = 5_000;

async function startConsuming(model: amqp.ChannelModel) {
  const channel = await model.createChannel();
  channel.on('error', (error: Error) =>
    log({ level: 'error', event: 'channel', error: error.message })
  );
  channel.on('close', () => {
    log({ level: 'info', event: 'channel', state: 'closed' });
    setTimeout(() => {
      // A newer channel means reconnection already replaced this one.
      if (!connectionDown && consumer?.channel === channel) {
        void exitForRestart('The channel closed while the connection stayed up.');
      }
    }, CHANNEL_CLOSE_GRACE_MS).unref();
  });

  // One batch at a time, in queue order, so a Patient is in before the Visits after it.
  await channel.prefetch(1);

  const { consumerTag } = await channel.consume(queueName, (delivery) => {
    if (delivery === null) {
      log({ level: 'error', event: 'consumer', state: 'cancelled by Ably' });
      void exitForRestart('Ably cancelled the consumer.');
      return;
    }
    if (stopping) return; // Left unacknowledged: Ably redelivers it to the next worker.

    inFlight = inFlight
      .then(() => processDelivery(channel, delivery))
      .catch((error: unknown) =>
        log({ level: 'error', event: 'delivery', error: describeError(error) })
      );
  });

  consumer = { channel, consumerTag };
  log({ level: 'info', event: 'consuming', queue: queueName, host: endpoint.hostname });
}

const connection = await amqp.connect(
  { protocol: 'amqps', ...endpoint, ...credentials, heartbeat: 30 },
  { recovery: { setup: startConsuming, initialMaxRetries: 3, waitForConnect: false } }
);

connection.on('connect', () => {
  connectionDown = false;
  log({ level: 'info', event: 'connection', state: 'connected' });
});
connection.on('disconnect', (error: Error) => {
  connectionDown = true;
  log({ level: 'error', event: 'connection', state: 'disconnected', reason: error.message });
});
connection.on('connect-failed', (error: Error) =>
  log({ level: 'error', event: 'connection', state: 'connect-failed', reason: error.message })
);
connection.on('reconnect-scheduled', ({ attempt, delay }: { attempt: number; delay: number }) =>
  log({ level: 'info', event: 'connection', state: 'reconnecting', attempt, delay })
);
connection.on('reconnect-failed', (error: Error) => {
  log({ level: 'error', event: 'connection', state: 'gave-up', reason: error.message });
  process.exit(1);
});
connection.on('error', (error: Error) =>
  log({ level: 'error', event: 'connection', error: error.message })
);

log({
  level: 'info',
  event: 'started',
  queue: queueName,
  client: clientFilter ?? null,
  tenantId,
  logPayload,
});
if (logPayload) {
  log({
    level: 'info',
    event: 'warning',
    message:
      'SOURCE_SYNC_LOG_PAYLOAD is on: Patient details will be printed. Local debugging only.',
  });
}

const statsTimer = setInterval(
  () => log({ level: 'info', event: 'stats', ...stats }),
  STATS_INTERVAL_MS
);

try {
  await connection.waitForConnect();
} catch (error) {
  log({ level: 'error', event: 'connection', state: 'gave-up', reason: errorMessage(error) });
  process.exit(1);
}

async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  log({ level: 'info', event: 'stopping', signal });
  clearInterval(statsTimer);

  try {
    if (consumer) await consumer.channel.cancel(consumer.consumerTag);
  } catch {
    // The channel is already closed; nothing is being delivered.
  }
  await inFlight;
  await connection.close();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
