import * as amqp from 'amqplib';

import { describeError } from '@/app/api/lib/utils/db-errors';
import type { SourceSyncContext } from '../schemas/source-sync-schema';
import {
  emptySourceSyncStats,
  processQueueDelivery,
  settleDelivery,
  type SourceSyncLog,
  type SourceSyncStats,
} from './source-sync-queue-processor';
import type { SourceSyncQueueSettings } from './source-sync-queue-settings';

// How long the queue must stay quiet, with nothing being applied, before the drain stops.
const IDLE_MS = 2_000;
// How often the drain checks whether to stop.
const POLL_MS = 200;
// How long past the deadline a batch being applied may keep going before it stops and is requeued.
const APPLY_GRACE_MS = 10_000;

/**
 * Why a drain stopped: the queue was empty, its time ran out, a delivery has to wait to be
 * retried, Ably cancelled the consumer, or applying a delivery threw.
 */
type DrainStop = 'empty' | 'deadline' | 'retry' | 'cancelled' | 'error';

export type SourceSyncDrainResult = {
  stoppedBy: DrainStop;
  waitingAtStart: number;
  stats: SourceSyncStats;
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Applies what is waiting in the Source Sync queue, one delivery at a time in queue order, and
 * stops when the queue is empty or `deadline` (epoch ms) passes. A batch still being applied at
 * the deadline gets 10 more seconds; if it is still not done it stops before its next record and
 * is requeued, so leave room for that and one record. Deliveries it did not settle stay in the
 * queue for the next drain. Run one drain at a time: Ably keeps a queue in order only for a
 * single consumer.
 */
export async function drainSourceSyncQueue(
  settings: SourceSyncQueueSettings,
  context: SourceSyncContext,
  { deadline, log }: { deadline: number; log: SourceSyncLog }
): Promise<SourceSyncDrainResult> {
  const stats = emptySourceSyncStats();
  const stopApplyingAt = deadline + APPLY_GRACE_MS;
  const options = { context, log, stats, stopApplyingAt, ...settings };
  let stop: DrainStop | null = null;
  const connection = await amqp.connect({
    protocol: 'amqps',
    ...settings.endpoint,
    ...settings.credentials,
    heartbeat: 30,
  });

  // A dropped connection or channel stops the drain; without a listener the error would throw
  // outside it. Whatever was not settled stays in the queue for the next drain.
  const lost = (error?: unknown) => {
    if (stop) return;
    const reason = error === undefined ? 'Connection closed.' : describeError(error);
    log({ level: 'error', event: 'connection', error: reason });
    stop = 'error';
  };
  connection.on('error', lost);
  connection.on('close', lost);

  try {
    const channel = await connection.createChannel();
    channel.on('error', lost);
    channel.on('close', lost);
    const { messageCount } = await channel.checkQueue(settings.queueName);

    if (messageCount === 0) {
      stop = 'empty';
      return { stoppedBy: stop, waitingAtStart: 0, stats };
    }

    let busy = false;
    let quietSince = Date.now();
    let inFlight = Promise.resolve();

    // One delivery at a time, in queue order, so a Patient is in before the Visits after it.
    await channel.prefetch(1);
    const { consumerTag } = await channel.consume(settings.queueName, (delivery) => {
      if (delivery === null) {
        stop ??= 'cancelled';
        return;
      }
      if (stop) return; // Left unsettled: the queue keeps it for the next drain.

      busy = true;
      inFlight = inFlight
        .then(async () => {
          const settlement = await processQueueDelivery(options, delivery);
          settleDelivery(channel, delivery, settlement, log);
          // A requeued delivery would come straight back; the next drain tries it again.
          if (settlement === 'requeue') {
            stop ??= Date.now() >= stopApplyingAt ? 'deadline' : 'retry';
          }
        })
        .catch((error: unknown) => {
          log({ level: 'error', event: 'delivery', error: describeError(error) });
          stop ??= 'error';
        })
        .finally(() => {
          busy = false;
          quietSince = Date.now();
        });
    });

    while (!stop) {
      await sleep(POLL_MS);
      // A connection error raised while this poll slept is the reason the drain stops.
      if (stop) break;
      if (Date.now() >= deadline) stop = 'deadline';
      else if (!busy && Date.now() - quietSince >= IDLE_MS) stop = 'empty';
    }

    const stoppedBy: DrainStop = stop;
    await channel.cancel(consumerTag).catch(() => undefined);
    await inFlight;

    return { stoppedBy, waitingAtStart: messageCount, stats };
  } finally {
    stop ??= 'error'; // Closing below is the drain's own, not a dropped connection.
    // Closing returns any delivery the drain did not settle to the queue.
    await connection.close().catch(() => undefined);
  }
}
