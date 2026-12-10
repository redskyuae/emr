import { beforeEach, describe, expect, it, vi } from 'vitest';

import { tenantRepository } from '../../tenant/repository/tenant-repository';
import { drainSourceSyncQueue } from '../queue/drain-source-sync-queue';
import { emptySourceSyncStats } from '../queue/source-sync-queue-processor';
import type { SourceSyncQueueSettings } from '../queue/source-sync-queue-settings';
import { sourceSyncRepository } from '../repository/source-sync-repository';
import { drainSourceSyncQueueCommand } from './drain-source-sync-queue-command';

vi.mock('../../tenant/repository/tenant-repository', () => ({
  tenantRepository: { getTenantById: vi.fn() },
}));
vi.mock('../repository/source-sync-repository', () => ({
  sourceSyncRepository: { runDrainExclusively: vi.fn() },
}));
vi.mock('../queue/drain-source-sync-queue', () => ({ drainSourceSyncQueue: vi.fn() }));

const getTenant = vi.mocked(tenantRepository.getTenantById);
const runExclusively = vi.mocked(sourceSyncRepository.runDrainExclusively);
const drain = vi.mocked(drainSourceSyncQueue);
const settings = { tenantId: 'tenant-1', queueName: 'q' } as SourceSyncQueueSettings;
const log = vi.fn();
const drained = { stoppedBy: 'empty' as const, waitingAtStart: 2, stats: emptySourceSyncStats() };

beforeEach(() => {
  vi.resetAllMocks();
});

describe('drainSourceSyncQueueCommand', () => {
  it('should refuse a Tenant that does not exist without touching the queue', async () => {
    getTenant.mockResolvedValue(undefined);

    expect(await drainSourceSyncQueueCommand(settings, { deadline: 1, log })).toEqual({
      success: false,
      errors: ['Tenant tenant-1 was not found.'],
      status: 503,
    });
    expect(runExclusively).not.toHaveBeenCalled();
  });

  it('should drain the queue into the Tenant, in its time zone, under the drain lock', async () => {
    getTenant.mockResolvedValue({ id: 'tenant-1', timeZone: 'Asia/Dubai' } as never);
    runExclusively.mockImplementation(async (_tenantId, work) => ({
      ran: true,
      result: await work(),
    }));
    drain.mockResolvedValue(drained);

    expect(await drainSourceSyncQueueCommand(settings, { deadline: 99, log })).toEqual({
      success: true,
      data: { ran: true, ...drained },
    });
    expect(runExclusively).toHaveBeenCalledWith('tenant-1', expect.any(Function));
    expect(drain).toHaveBeenCalledWith(
      settings,
      { tenantId: 'tenant-1', timeZone: 'Asia/Dubai' },
      { deadline: 99, log }
    );
  });

  it('should do nothing while another drain is running', async () => {
    getTenant.mockResolvedValue({ id: 'tenant-1', timeZone: 'Asia/Dubai' } as never);
    runExclusively.mockResolvedValue({ ran: false });

    expect(await drainSourceSyncQueueCommand(settings, { deadline: 1, log })).toEqual({
      success: true,
      data: { ran: false, reason: 'another drain is running' },
    });
    expect(drain).not.toHaveBeenCalled();
  });
});
