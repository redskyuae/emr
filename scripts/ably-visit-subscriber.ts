/**
 * Visit Sync worker: a long-running process that takes Source Visit changes from an Ably Queue
 * over AMQP and applies them to one Tenant's Visits. Ably keeps each message in the queue until
 * the worker acknowledges it, so nothing published while the worker is down is lost (within the
 * queue's TTL). It holds a connection open, so run it on a host that stays up (a VM, container
 * or worker service), not on Vercel.
 *
 *   bun run sync:visits
 *
 * Environment:
 *   ABLY_API_KEY           Ably API key allowed to consume the queue (required)
 *   ABLY_QUEUE_ENDPOINT    The queue's AMQP endpoint from the Ably dashboard, e.g.
 *                          "amqps://us-east-1-a-queue.ably.io:5671/shared" or just its host (required)
 *   ABLY_VISIT_QUEUE       Queue name, "<appId>:<queue>" (required)
 *   ABLY_VISIT_CHANNEL     Only handle messages routed from this channel (optional; default: all)
 *   VISIT_SYNC_TENANT_ID   Tenant the Visits belong to (required)
 *   DATABASE_URL           The EMR database
 */
import * as amqp from 'amqplib';

import { tenantRepository } from '../app/api/lib/modules/tenant/repository/tenant-repository';
import { decodeAblyQueueDelivery, settlementFor } from './lib/ably-queue-delivery';
import { handleVisitSyncMessage } from './lib/visit-sync-message-handler';

// A retryable failure (usually the database being unreachable) waits this long before its
// message goes back to the queue, so the worker does not spin on it.
const RETRY_DELAY_MS = 5_000;

function requiredEnv(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function log(record: Record<string, unknown>) {
  const line = JSON.stringify({ at: new Date().toISOString(), worker: 'visit-sync', ...record });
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

const queueName = requiredEnv('ABLY_VISIT_QUEUE');
const tenantId = requiredEnv('VISIT_SYNC_TENANT_ID');
const channelFilter = process.env.ABLY_VISIT_CHANNEL?.trim() || undefined;
const credentials = keyCredentials(requiredEnv('ABLY_API_KEY'));
const endpoint = queueEndpoint(requiredEnv('ABLY_QUEUE_ENDPOINT'));

const tenant = await tenantRepository.getTenantById(tenantId);
if (!tenant) throw new Error(`Tenant ${tenantId} was not found`);
const context = { tenantId: tenant.id, timeZone: tenant.timeZone };

let stopping = false;
let inFlight = Promise.resolve();
let consumer: { channel: amqp.Channel; consumerTag: string } | null = null;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function processDelivery(channel: amqp.Channel, delivery: amqp.ConsumeMessage) {
  const deliveryTag = delivery.fields.deliveryTag;
  const decoded = await decodeAblyQueueDelivery(delivery);

  if (!decoded.success) {
    log({
      level: 'error',
      event: 'delivery',
      deliveryTag,
      settlement: 'dead-letter',
      error: decoded.error,
    });
    settle(channel, delivery, 'dead-letter');
    return;
  }

  const settlements = [];

  for (const message of decoded.messages) {
    if (channelFilter && message.channel !== channelFilter) {
      log({
        level: 'error',
        event: 'message',
        ablyMessageId: message.id ?? null,
        channel: message.channel,
        outcome: 'failed',
        errors: [`Message came from channel ${message.channel}, not ${channelFilter}.`],
      });
      settlements.push('dead-letter' as const);
      continue;
    }

    const record = await handleVisitSyncMessage(message, context);
    log({
      event: 'message',
      channel: message.channel,
      redelivered: delivery.fields.redelivered,
      ...record,
    });

    if (record.outcome === 'failed') settlements.push(record.retryable ? 'requeue' : 'dead-letter');
  }

  const settlement = settlementFor(settlements);
  if (settlement === 'requeue') await sleep(RETRY_DELAY_MS);
  settle(channel, delivery, settlement);
}

function settle(
  channel: amqp.Channel,
  delivery: amqp.ConsumeMessage,
  settlement: ReturnType<typeof settlementFor>
) {
  try {
    if (settlement === 'ack') channel.ack(delivery);
    else channel.nack(delivery, false, settlement === 'requeue');
  } catch (error) {
    // The channel closed while the message was being applied. Ably redelivers it on the next
    // connection, and the Visit's source version makes applying it a second time a no-op.
    log({ level: 'error', event: 'settle', settlement, error: errorMessage(error) });
  }
}

async function startConsuming(model: amqp.ChannelModel) {
  const channel = await model.createChannel();
  channel.on('error', (error: Error) =>
    log({ level: 'error', event: 'channel', error: error.message })
  );
  channel.on('close', () => log({ level: 'info', event: 'channel', state: 'closed' }));

  // One message at a time, in queue order, so two versions of one Source Visit never race.
  await channel.prefetch(1);

  const { consumerTag } = await channel.consume(queueName, (delivery) => {
    if (delivery === null) {
      log({ level: 'error', event: 'consumer', state: 'cancelled by Ably' });
      return;
    }
    if (stopping) return; // Left unacknowledged: Ably redelivers it to the next worker.

    inFlight = inFlight
      .then(() => processDelivery(channel, delivery))
      .catch((error: unknown) =>
        log({ level: 'error', event: 'delivery', error: errorMessage(error) })
      );
  });

  consumer = { channel, consumerTag };
  log({ level: 'info', event: 'consuming', queue: queueName, host: endpoint.hostname });
}

const connection = await amqp.connect(
  { protocol: 'amqps', ...endpoint, ...credentials, heartbeat: 30 },
  { recovery: { setup: startConsuming, initialMaxRetries: 3, waitForConnect: false } }
);

connection.on('connect', () => log({ level: 'info', event: 'connection', state: 'connected' }));
connection.on('disconnect', (error: Error) =>
  log({ level: 'error', event: 'connection', state: 'disconnected', reason: error.message })
);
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
  channel: channelFilter ?? null,
  tenantId,
});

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
