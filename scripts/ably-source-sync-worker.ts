/**
 * Source Sync worker: a long-running process that takes Patient and Visit changes from the
 * Source System's Ably Queue over AMQP and applies them to one Tenant. Ably keeps each message
 * in the queue until the worker settles it, so nothing published while the worker is down is
 * lost (within the queue's TTL). It holds a connection open, so run it on a host that stays up
 * (a VM, container or worker service), not on Vercel.
 *
 *   bun run sync:source
 *
 * Each Ably message is one batch: a wrapper naming the record type (patients or visits) whose
 * body holds up to a few dozen records. A Visit whose Patient has not arrived yet is parked and
 * applied as soon as Patient Sync brings the Patient in.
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

import { sourceSyncBatchSchema } from '../app/api/lib/modules/source-sync/schemas/source-sync-schema';
import { tenantRepository } from '../app/api/lib/modules/tenant/repository/tenant-repository';
import { decodeAblyQueueDelivery, settlementFor } from './lib/ably-queue-delivery';
import { describeError, handleSourceSyncRecord } from './lib/source-sync-record-handler';

// A retryable failure (usually the database being unreachable) waits this long before its
// message goes back to the queue, so the worker does not spin on it.
const RETRY_DELAY_MS = 5_000;

// How often the worker prints its running totals, so a quiet log still shows it is alive.
const STATS_INTERVAL_MS = 60_000;

// The most of an undecodable body that payload logging prints.
const MAX_LOGGED_BODY = 4_000;

type Settlement = Parameters<typeof settlementFor>[0][number];
type RecordLog = Awaited<ReturnType<typeof handleSourceSyncRecord>>[number];

function requiredEnv(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function log(record: Record<string, unknown>) {
  const line = JSON.stringify({ at: new Date().toISOString(), worker: 'source-sync', ...record });
  if (record.level === 'error') console.error(line);
  else console.log(line);
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Ably queue credentials are the key itself: its name is the user, its secret the password. */
function keyCredentials(key: string) {
  const separator = key.indexOf(':');
  if (separator <= 0 || separator === key.length - 1) {
    throw new Error('ABLY_API_KEY must look like <appId>.<keyId>:<secret>');
  }
  return { username: key.slice(0, separator), password: key.slice(separator + 1) };
}

/** Accepts the endpoint as the dashboard shows it or as a bare host; Ably uses TLS on 5671. */
function queueEndpoint(value: string) {
  const url = new URL(value.includes('://') ? value : `amqps://${value}`);
  const vhost = decodeURIComponent(url.pathname.replace(/^\//, '')) || 'shared';
  return { hostname: url.hostname, port: Number(url.port) || 5671, vhost };
}

/** Message data published as a JSON string arrives as text; published as an object, parsed. */
function parseData(data: unknown) {
  if (typeof data !== 'string') return data;

  try {
    return JSON.parse(data) as unknown;
  } catch {
    return data;
  }
}

const queueName = requiredEnv('ABLY_SYNC_QUEUE');
const tenantId = requiredEnv('SOURCE_SYNC_TENANT_ID');
const clientFilter = process.env.SOURCE_SYNC_CLIENT?.trim() || undefined;
const logPayload = process.env.SOURCE_SYNC_LOG_PAYLOAD?.trim().toLowerCase() === 'true';
const credentials = keyCredentials(requiredEnv('ABLY_API_KEY'));
const endpoint = queueEndpoint(requiredEnv('ABLY_QUEUE_ENDPOINT'));

const tenant = await tenantRepository.getTenantById(tenantId);
if (!tenant) throw new Error(`Tenant ${tenantId} was not found`);
const context = { tenantId: tenant.id, timeZone: tenant.timeZone };

let stopping = false;
let inFlight = Promise.resolve();
let consumer: { channel: amqp.Channel; consumerTag: string } | null = null;

const emptyCounts = () => ({
  created: 0,
  updated: 0,
  removed: 0,
  skipped: 0,
  parked: 0,
  failed: 0,
});
const stats = {
  deliveries: 0,
  batches: 0,
  patients: emptyCounts(),
  visits: emptyCounts(),
  releasedVisits: emptyCounts(),
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** What one record's lines mean for the delivery holding it. */
function recordSettlement(line: RecordLog): Settlement {
  if (line.outcome !== 'failed') return 'ack';
  if (line.retryable) return 'requeue';
  // A released Visit that still fails stays parked for the next time its Patient syncs; only
  // the record the batch itself carried goes to the dead letter queue.
  return line.releasedBy === undefined ? 'dead-letter' : 'ack';
}

async function processBatch(deliveryTag: number, data: unknown): Promise<Settlement[]> {
  const parsed = sourceSyncBatchSchema.safeParse(parseData(data));

  if (!parsed.success) {
    log({
      level: 'error',
      event: 'batch',
      deliveryTag,
      settlement: 'dead-letter',
      errors: parsed.error.issues.map((issue) => issue.message),
    });
    return ['dead-letter'];
  }

  const batch = parsed.data;
  const summary = {
    event: 'batch',
    deliveryTag,
    type: batch.type,
    client: batch.client,
    batchId: batch.batchId,
    mode: batch.mode,
    dryRun: batch.dryRun,
    records: batch.records.length,
  };

  if (logPayload) {
    log({ level: 'info', event: 'payload', deliveryTag, records: batch.records });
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
  for (const record of batch.records) {
    for (const line of await handleSourceSyncRecord(batch.type, record, context)) {
      const counts = line.releasedBy === undefined ? outcomes : released;
      counts[line.outcome] += 1;
      (line.releasedBy !== undefined
        ? stats.releasedVisits
        : batch.type === 'patients'
          ? stats.patients
          : stats.visits)[line.outcome] += 1;
      settlements.push(recordSettlement(line));

      if (line.outcome === 'failed') {
        log({ event: 'record', deliveryTag, batchId: batch.batchId, ...line });
      }
    }
  }

  const settlement = settlementFor(settlements);
  log({
    ...summary,
    level: settlement === 'ack' ? 'info' : 'error',
    settlement,
    outcomes,
    ...(batch.type === 'patients' ? { releasedVisits: released } : {}),
  });

  return settlements;
}

async function processDelivery(channel: amqp.Channel, delivery: amqp.ConsumeMessage) {
  const deliveryTag = delivery.fields.deliveryTag;
  const headers = Object.keys(delivery.properties.headers ?? {});
  const enveloped = !headers.some((name) => name.toLowerCase() === 'x-ably-envelope-source');

  stats.deliveries += 1;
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
      ...(logPayload
        ? { body: delivery.content.toString('utf8').slice(0, MAX_LOGGED_BODY), headers }
        : {}),
    });
    settle(channel, delivery, 'dead-letter');
    return;
  }

  const settlements: Settlement[] = [];

  for (const message of decoded.messages) {
    settlements.push(...(await processBatch(deliveryTag, message.data)));
  }

  const settlement = settlementFor(settlements);
  if (settlement === 'requeue') await sleep(RETRY_DELAY_MS);
  settle(channel, delivery, settlement);
}

function settle(channel: amqp.Channel, delivery: amqp.ConsumeMessage, settlement: Settlement) {
  try {
    if (settlement === 'ack') channel.ack(delivery);
    else channel.nack(delivery, false, settlement === 'requeue');
  } catch (error) {
    // The channel closed while the batch was being applied. Ably redelivers it on the next
    // connection, and each record's source version makes applying it again a no-op.
    log({ level: 'error', event: 'settle', settlement, error: errorMessage(error) });
  }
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
