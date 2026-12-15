import { beforeEach, describe, expect, it, vi } from 'vitest';

import { drainSourceSyncQueue } from '../queue/drain-source-sync-queue';
import { emptySourceSyncStats } from '../queue/source-sync-queue-processor';
import type { SourceSyncQueueSettings } from '../queue/source-sync-queue-settings';
import { sourceSyncRepository } from '../repository/source-sync-repository';
import { validateSourceSyncDrain } from '../validator/drain-source-sync-queue-validator';
import { drainSourceSyncQueueCommand } from './drain-source-sync-queue-command';

vi.mock('../validator/drain-source-sync-queue-validator', () => ({
  validateSourceSyncDrain: vi.fn(),
}));
vi.mock('../repository/source-sync-repository', () => ({
  sourceSyncRepository: { runDrainExclusively: vi.fn() },
}));
vi.mock('../queue/drain-source-sync-queue', () => ({ drainSourceSyncQueue: vi.fn() }));

const validate = vi.mocked(validateSourceSyncDrain);
const runExclusively = vi.mocked(sourceSyncRepository.runDrainExclusively);
const drain = vi.mocked(drainSourceSyncQueue);
const settings = { tenantId: 'tenant-1', queueName: 'q' } as SourceSyncQueueSettings;
const context = { tenantId: 'tenant-1', timeZone: 'Asia/Dubai' };
const log = vi.fn();
const drained = { stoppedBy: 'empty' as const, waitingAtStart: 2, stats: emptySourceSyncStats() };

beforeEach(() => {
  vi.resetAllMocks();
});

describe('drainSourceSyncQueueCommand', () => {
  it('should return a validation failure without taking the lock or touching the queue', async () => {
    const failure = {
      success: false as const,
      errors: ['Tenant tenant-1 was not found.'],
      status: 503,
    };
    validate.mockResolvedValue(failure);

    expect(await drainSourceSyncQueueCommand(settings, { deadline: 1, log })).toEqual(failure);
    expect(validate).toHaveBeenCalledWith(settings, 1);
    expect(runExclusively).not.toHaveBeenCalled();
    expect(drain).not.toHaveBeenCalled();
  });

  it('should drain the queue into the validated Tenant under the drain lock', async () => {
    validate.mockResolvedValue({ success: true, data: context });
    runExclusively.mockImplementation(async (_tenantId, work) => ({
      ran: true,
      result: await work(),
    }));
    drain.mockResolvedValue(drained);

    expect(await drainSourceSyncQueueCommand(settings, { deadline: 99, log })).toEqual({
      success: true,
      data: { ran: true, ...drained },
    });
    expect(validate.mock.invocationCallOrder[0]).toBeLessThan(
      runExclusively.mock.invocationCallOrder[0]
    );
    expect(runExclusively).toHaveBeenCalledWith('tenant-1', expect.any(Function));
    expect(drain).toHaveBeenCalledWith(settings, context, { deadline: 99, log });
  });

  it('should do nothing while another drain is running', async () => {
    validate.mockResolvedValue({ success: true, data: context });
    runExclusively.mockResolvedValue({ ran: false });

    expect(await drainSourceSyncQueueCommand(settings, { deadline: 1, log })).toEqual({
      success: true,
      data: { ran: false, reason: 'another drain is running' },
    });
    expect(drain).not.toHaveBeenCalled();
  });
});
