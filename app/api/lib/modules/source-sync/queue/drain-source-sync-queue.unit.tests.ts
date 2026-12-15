import { EventEmitter } from 'node:events';

import * as amqp from 'amqplib';
import type { ConsumeMessage } from 'amqplib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { drainSourceSyncQueue } from './drain-source-sync-queue';
import { processQueueDelivery, settleDelivery } from './source-sync-queue-processor';
import type { SourceSyncQueueSettings } from './source-sync-queue-settings';

vi.mock('amqplib', () => ({ connect: vi.fn() }));
vi.mock('./source-sync-queue-processor', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./source-sync-queue-processor')>()),
  processQueueDelivery: vi.fn(),
  settleDelivery: vi.fn(),
}));

const connect = vi.mocked(amqp.connect);
const applyDelivery = vi.mocked(processQueueDelivery);
const settle = vi.mocked(settleDelivery);
const context = { tenantId: 'tenant-1', timeZone: 'Asia/Kolkata' };
const settings: SourceSyncQueueSettings = {
  queueName: 'FPp9mA:AyurvedicTest',
  tenantId: 'tenant-1',
  clientFilter: 'AyurvedicTest',
  logPayload: false,
  credentials: { username: 'FPp9mA.key1', password: 'secret' },
  endpoint: { hostname: 'queue.example.test', port: 5671, vhost: 'shared' },
};

let deliver: (message: ConsumeMessage | null) => void;
type Mocked = EventEmitter & { [method: string]: ReturnType<typeof vi.fn> };

let channel: Mocked;
let connection: Mocked;

function setUp(waiting: number) {
  channel = Object.assign(new EventEmitter(), {
    checkQueue: vi.fn().mockResolvedValue({ messageCount: waiting }),
    prefetch: vi.fn().mockResolvedValue({}),
    consume: vi.fn(async (_queue: string, onMessage: typeof deliver) => {
      deliver = onMessage;
      return { consumerTag: 'c-1' };
    }),
    cancel: vi.fn().mockResolvedValue({}),
  }) as unknown as Mocked;
  connection = Object.assign(new EventEmitter(), {
    createChannel: vi.fn().mockResolvedValue(channel),
    close: vi.fn(async () => {
      connection.emit('close');
    }),
  }) as unknown as Mocked;
  connect.mockResolvedValue(connection as never);
}

const message = (tag: number) => ({ fields: { deliveryTag: tag } }) as ConsumeMessage;

function drain(deadlineInMs = 60_000) {
  const log = vi.fn();
  const result = drainSourceSyncQueue(settings, context, {
    deadline: Date.now() + deadlineInMs,
    log,
  });
  return { result, log };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('drainSourceSyncQueue', () => {
  it('should stop at once without consuming when the queue is empty', async () => {
    setUp(0);

    expect(await drain().result).toMatchObject({ stoppedBy: 'empty', waitingAtStart: 0 });
    expect(channel.consume).not.toHaveBeenCalled();
    expect(connection.close).toHaveBeenCalled();
  });

  it('should apply waiting deliveries in order, one at a time, and stop once the queue is quiet', async () => {
    setUp(2);
    applyDelivery.mockResolvedValue('ack');
    const { result } = drain();
    await vi.advanceTimersByTimeAsync(0);

    expect(channel.prefetch).toHaveBeenCalledWith(1);
    deliver(message(1));
    deliver(message(2));
    await vi.advanceTimersByTimeAsync(2_500);

    expect(await result).toMatchObject({ stoppedBy: 'empty', waitingAtStart: 2 });
    expect(settle.mock.calls.map((call) => [call[1], call[2]])).toEqual([
      [message(1), 'ack'],
      [message(2), 'ack'],
    ]);
    expect(channel.cancel).toHaveBeenCalledWith('c-1');
    expect(connection.close).toHaveBeenCalled();
  });

  it('should stop after a delivery that has to be retried, leaving later ones in the queue', async () => {
    setUp(2);
    applyDelivery.mockResolvedValue('requeue');
    const { result } = drain();
    await vi.advanceTimersByTimeAsync(0);

    deliver(message(1));
    await vi.advanceTimersByTimeAsync(0);
    deliver(message(2));
    await vi.advanceTimersByTimeAsync(500);

    expect(await result).toMatchObject({ stoppedBy: 'retry' });
    expect(applyDelivery).toHaveBeenCalledTimes(1);
    expect(settle).toHaveBeenCalledWith(channel, message(1), 'requeue', expect.any(Function));
  });

  it('should finish the delivery in hand when the deadline passes', async () => {
    setUp(1);
    applyDelivery.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve('ack'), 3_000))
    );
    const { result } = drain(1_000);
    await vi.advanceTimersByTimeAsync(0);

    deliver(message(1));
    await vi.advanceTimersByTimeAsync(3_500);

    expect(await result).toMatchObject({ stoppedBy: 'deadline' });
    expect(settle).toHaveBeenCalledWith(channel, message(1), 'ack', expect.any(Function));
  });

  it('should stop when Ably cancels the consumer', async () => {
    setUp(1);
    const { result } = drain();
    await vi.advanceTimersByTimeAsync(0);

    deliver(null);
    await vi.advanceTimersByTimeAsync(500);

    expect(await result).toMatchObject({ stoppedBy: 'cancelled' });
  });

  it('should log a delivery that throws by its error type and stop', async () => {
    setUp(1);
    applyDelivery.mockRejectedValue(new TypeError('Patient Asha Rao'));
    const { result, log } = drain();
    await vi.advanceTimersByTimeAsync(0);

    deliver(message(1));
    await vi.advanceTimersByTimeAsync(500);

    expect(await result).toMatchObject({ stoppedBy: 'error' });
    expect(log).toHaveBeenCalledWith({
      level: 'error',
      event: 'delivery',
      error: 'Unexpected TypeError.',
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain('Asha');
  });

  it('should stop, without throwing, when Ably drops the connection', async () => {
    setUp(1);
    const { result, log } = drain();
    await vi.advanceTimersByTimeAsync(0);

    connection.emit('error', new Error('read ECONNRESET'));
    connection.emit('close', new Error('read ECONNRESET'));
    await vi.advanceTimersByTimeAsync(500);

    expect(await result).toMatchObject({ stoppedBy: 'error' });
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith({
      level: 'error',
      event: 'connection',
      error: 'Unexpected Error.',
    });
  });

  it('should report a connection dropped while it waited, even once the deadline has passed', async () => {
    setUp(1);
    const { result } = drain(100);
    await vi.advanceTimersByTimeAsync(50);

    connection.emit('error', new Error('read ECONNRESET'));
    connection.emit('close', new Error('read ECONNRESET'));
    await vi.advanceTimersByTimeAsync(500);

    expect(await result).toMatchObject({ stoppedBy: 'error' });
  });

  it('should stop when Ably closes the channel', async () => {
    setUp(1);
    const { result } = drain();
    await vi.advanceTimersByTimeAsync(0);

    channel.emit('close');
    await vi.advanceTimersByTimeAsync(500);

    expect(await result).toMatchObject({ stoppedBy: 'error' });
  });

  it('should not log its own closing of the connection as a dropped one', async () => {
    setUp(0);
    const { result, log } = drain();

    await result;

    expect(connection.close).toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it('should give a batch in hand time past the deadline to stop between records', async () => {
    setUp(1);
    applyDelivery.mockImplementation(async (options) => {
      expect(options.stopApplyingAt).toBe(Date.now() + 1_000 + 10_000);
      await new Promise((resolve) => setTimeout(resolve, 12_000));
      return 'requeue';
    });
    const { result } = drain(1_000);
    await vi.advanceTimersByTimeAsync(0);

    deliver(message(1));
    await vi.advanceTimersByTimeAsync(12_500);

    expect(await result).toMatchObject({ stoppedBy: 'deadline' });
    expect(settle).toHaveBeenCalledWith(channel, message(1), 'requeue', expect.any(Function));
  });

  it('should close the connection when reading the queue fails', async () => {
    setUp(1);
    channel.checkQueue.mockRejectedValue(new Error('NOT_FOUND'));

    await expect(drain().result).rejects.toThrow('NOT_FOUND');
    expect(connection.close).toHaveBeenCalled();
  });
});
