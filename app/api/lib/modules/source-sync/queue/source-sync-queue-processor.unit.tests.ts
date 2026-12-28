import type { Channel, ConsumeMessage } from 'amqplib';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { recordSourceSyncOutcome } from './record-source-sync-outcome';
import { handleSourceSyncRecord } from './source-sync-record-handler';
import {
  emptySourceSyncStats,
  processChannelMessages,
  processQueueDelivery,
  settleDelivery,
  type SourceSyncQueueOptions,
} from './source-sync-queue-processor';

vi.mock('./source-sync-record-handler', () => ({ handleSourceSyncRecord: vi.fn() }));

vi.mock('./record-source-sync-outcome', () => ({ recordSourceSyncOutcome: vi.fn() }));

const recordOutcome = vi.mocked(recordSourceSyncOutcome);
const handle = vi.mocked(handleSourceSyncRecord);
const context = { tenantId: 'tenant-1', timeZone: 'Asia/Kolkata' };

function line(overrides: Record<string, unknown> = {}) {
  return {
    level: 'info' as const,
    record: 'patient' as const,
    sourceId: 4512,
    sourceVersion: 3,
    operation: 'upsert',
    outcome: 'updated' as const,
    emrId: 70,
    retryable: false,
    errors: [],
    ...overrides,
  };
}

function delivery(batch: Record<string, unknown>, wrapper: Record<string, unknown> = {}) {
  const data = JSON.stringify({
    type: 'patients',
    client: 'AyurvedicTest',
    body: JSON.stringify({ batchId: 'b-1', mode: 'delta', dryRun: false, ...batch }),
    ...wrapper,
  });
  const envelope = { source: 'channel.message', channel: 'sync', messages: [{ id: 'm-1', data }] };

  return {
    content: Buffer.from(JSON.stringify(envelope)),
    fields: { deliveryTag: 7, redelivered: false },
    properties: { headers: {} },
  } as unknown as ConsumeMessage;
}

function options(overrides: Partial<SourceSyncQueueOptions> = {}): SourceSyncQueueOptions {
  return {
    context,
    clientFilter: 'AyurvedicTest',
    logPayload: false,
    log: vi.fn(),
    stats: emptySourceSyncStats(),
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe('last sync status', () => {
  it('should record how a delivery went once, for its Tenant', async () => {
    handle.mockResolvedValue([line()]);
    const opts = options();

    await processQueueDelivery(opts, delivery({ records: [{ a: 1 }, { a: 2 }] }));

    expect(recordOutcome.mock.calls).toEqual([['tenant-1', 'ack', opts.log]]);
  });

  it('should record a delivery with a record that failed', async () => {
    handle.mockResolvedValue([line({ level: 'error', outcome: 'failed', retryable: true })]);

    await processQueueDelivery(options(), delivery({ records: [{ a: 1 }] }));

    expect(recordOutcome).toHaveBeenCalledWith('tenant-1', 'requeue', expect.any(Function));
  });

  it('should record a delivery that cannot be decoded', async () => {
    const unreadable = { ...delivery({ records: [] }), content: Buffer.from('not json') };

    await processQueueDelivery(options(), unreadable as ConsumeMessage);

    expect(recordOutcome).toHaveBeenCalledWith('tenant-1', 'dead-letter', expect.any(Function));
  });
});

describe('processQueueDelivery', () => {
  it('should apply each record in order, count it and acknowledge the delivery', async () => {
    handle.mockResolvedValue([line()]);
    const opts = options();

    expect(await processQueueDelivery(opts, delivery({ records: [{ a: 1 }, { a: 2 }] }))).toBe(
      'ack'
    );
    expect(handle.mock.calls).toEqual([
      ['patients', { a: 1 }, context],
      ['patients', { a: 2 }, context],
    ]);
    expect(opts.stats).toMatchObject({ deliveries: 1, batches: 1, patients: { updated: 2 } });
  });

  it('should stop between records and requeue the delivery once its time runs out', async () => {
    const opts = options({ stopApplyingAt: Date.now() + 60_000 });
    handle.mockImplementationOnce(async () => {
      opts.stopApplyingAt = Date.now() - 1;
      return [line()];
    });

    const settlement = await processQueueDelivery(
      opts,
      delivery({ records: [{ a: 1 }, { a: 2 }] })
    );

    expect(settlement).toBe('requeue');
    expect(handle).toHaveBeenCalledTimes(1);
    expect(opts.log).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'batch', settlement: 'requeue', applied: 1 })
    );
  });

  it('should count treatments, sessions and released records in their own totals', async () => {
    handle
      .mockResolvedValueOnce([
        line({ record: 'treatment', outcome: 'created' }),
        line({ record: 'treatment-session', outcome: 'created', releasedBy: 77 }),
      ])
      .mockResolvedValueOnce([line({ record: 'treatment-session', outcome: 'updated' })]);
    const opts = options();

    await processQueueDelivery(opts, delivery({ records: [{}] }, { type: 'treatments' }));
    await processQueueDelivery(opts, delivery({ records: [{}] }, { type: 'treatment-sessions' }));

    expect(handle.mock.calls.map((call) => call[0])).toEqual(['treatments', 'treatment-sessions']);
    expect(opts.stats).toMatchObject({
      treatments: { created: 1 },
      treatmentSessions: { updated: 1 },
      released: { created: 1 },
    });
    expect(opts.log).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'treatments',
        released: expect.objectContaining({ created: 1 }),
      })
    );
  });

  it('should count consultations in their own total and log what a Visit released', async () => {
    handle
      .mockResolvedValueOnce([line({ record: 'consultation', outcome: 'parked' })])
      .mockResolvedValueOnce([
        line({ record: 'visit', outcome: 'created' }),
        line({ record: 'consultation', outcome: 'created', releasedBy: 15074 }),
      ]);
    const opts = options();

    await processQueueDelivery(opts, delivery({ records: [{}] }, { type: 'consultations' }));
    await processQueueDelivery(opts, delivery({ records: [{}] }, { type: 'visits' }));

    expect(opts.stats).toMatchObject({
      consultations: { parked: 1 },
      visits: { created: 1 },
      released: { created: 1 },
    });
    expect(opts.log).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'visits',
        released: expect.objectContaining({ created: 1 }),
      })
    );
  });

  it('should requeue a delivery holding a retryable failure', async () => {
    handle.mockResolvedValue([line({ outcome: 'failed', retryable: true, errors: ['x'] })]);

    expect(await processQueueDelivery(options(), delivery({ records: [{}] }))).toBe('requeue');
  });

  it('should dead-letter a permanent failure but not a released Visit that still fails', async () => {
    handle.mockResolvedValueOnce([line({ outcome: 'failed', errors: ['x'] })]);
    expect(await processQueueDelivery(options(), delivery({ records: [{}] }))).toBe('dead-letter');

    handle.mockResolvedValueOnce([
      line(),
      line({ record: 'visit', outcome: 'failed', errors: ['x'], releasedBy: 4512 }),
    ]);
    const opts = options();
    expect(await processQueueDelivery(opts, delivery({ records: [{}] }))).toBe('ack');
    expect(opts.stats.released.failed).toBe(1);
  });

  it('should dead-letter a batch from another client without applying it', async () => {
    expect(
      await processQueueDelivery(options(), delivery({ records: [{}] }, { client: 'Other' }))
    ).toBe('dead-letter');
    expect(handle).not.toHaveBeenCalled();
  });

  it('should acknowledge a dry run without applying it', async () => {
    expect(await processQueueDelivery(options(), delivery({ dryRun: true, records: [{}] }))).toBe(
      'ack'
    );
    expect(handle).not.toHaveBeenCalled();
  });

  it('should dead-letter a delivery that is not a Source Sync batch', async () => {
    const bad = {
      content: Buffer.from('not json'),
      fields: { deliveryTag: 1, redelivered: false },
      properties: { headers: {} },
    } as unknown as ConsumeMessage;

    expect(await processQueueDelivery(options(), bad)).toBe('dead-letter');
  });
});

describe('settleDelivery', () => {
  const message = {} as ConsumeMessage;

  it('should ack, dead-letter without requeue, or requeue', () => {
    const channel = { ack: vi.fn(), nack: vi.fn() };

    settleDelivery(channel as unknown as Channel, message, 'ack', vi.fn());
    settleDelivery(channel as unknown as Channel, message, 'dead-letter', vi.fn());
    settleDelivery(channel as unknown as Channel, message, 'requeue', vi.fn());

    expect(channel.ack).toHaveBeenCalledWith(message);
    expect(channel.nack.mock.calls).toEqual([
      [message, false, false],
      [message, false, true],
    ]);
  });

  it('should log instead of throwing when the channel has closed', () => {
    const log = vi.fn();
    const channel = {
      ack: vi.fn(() => {
        throw new Error('Channel closed');
      }),
    };

    settleDelivery(channel as unknown as Channel, message, 'ack', log);

    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'settle', error: 'Channel closed' })
    );
  });
});

describe('processChannelMessages', () => {
  const message = (records: unknown[]) => ({
    data: JSON.stringify({
      type: 'patients',
      client: 'AyurvedicTest',
      body: JSON.stringify({ batchId: 'b-1', mode: 'delta', dryRun: false, records }),
    }),
  });

  it('should apply every message in order and name the webhook request in its log lines', async () => {
    handle.mockResolvedValue([line()]);
    const opts = options();

    const settlement = await processChannelMessages(opts, { webhookRequest: 'req-1' }, [
      message([{ a: 1 }]),
      message([{ a: 2 }]),
    ]);

    expect(settlement).toBe('ack');
    expect(handle).toHaveBeenCalledTimes(2);
    expect(opts.stats.patients.updated).toBe(2);
    expect(opts.log).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'batch', webhookRequest: 'req-1', settlement: 'ack' })
    );
  });

  it('should settle by the worst message', async () => {
    handle
      .mockResolvedValueOnce([line()])
      .mockResolvedValueOnce([line({ outcome: 'failed', retryable: true, level: 'error' })]);

    expect(
      await processChannelMessages(options(), { webhookRequest: 'req-1' }, [
        message([{ a: 1 }]),
        message([{ a: 2 }]),
      ])
    ).toBe('requeue');
  });

  it('should dead-letter a message that is not a Source Sync batch', async () => {
    expect(
      await processChannelMessages(options(), { webhookRequest: 'req-1' }, [{ data: 'nope' }])
    ).toBe('dead-letter');
    expect(handle).not.toHaveBeenCalled();
  });
});
