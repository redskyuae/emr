import { beforeEach, describe, expect, it, vi } from 'vitest';

import { sourceSyncRepository } from '../repository/source-sync-repository';
import { recordSourceSyncOutcome } from './record-source-sync-outcome';

vi.mock('../repository/source-sync-repository', () => ({
  sourceSyncRepository: { recordStatus: vi.fn() },
}));

const repo = vi.mocked(sourceSyncRepository);
const log = vi.fn();

describe('recordSourceSyncOutcome', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it.each([
    ['ack', 'SUCCEEDED'],
    ['requeue', 'FAILED'],
    ['dead-letter', 'FAILED'],
  ] as const)('should record a delivery settled as %s as %s', async (settlement, outcome) => {
    await recordSourceSyncOutcome('tenant-1', settlement, log);

    expect(repo.recordStatus).toHaveBeenCalledWith('tenant-1', outcome, expect.any(Date));
    expect(log).not.toHaveBeenCalled();
  });

  it('should log, not throw, when the status cannot be written', async () => {
    repo.recordStatus.mockRejectedValue(new Error('connection terminated'));

    await expect(recordSourceSyncOutcome('tenant-1', 'ack', log)).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ level: 'error', event: 'status' }));
  });
});
