import { beforeEach, describe, expect, it, vi } from 'vitest';

import { sourceSyncRepository } from '../repository/source-sync-repository';
import { getSourceSyncStatusQuery } from './get-source-sync-status-query';

vi.mock('../repository/source-sync-repository', () => ({
  sourceSyncRepository: { getStatus: vi.fn() },
}));

const repo = vi.mocked(sourceSyncRepository);
const status = {
  lastOutcome: 'FAILED' as const,
  lastSyncedOn: new Date('2026-12-24T05:10:00Z'),
  lastSucceededOn: null,
};

describe('getSourceSyncStatusQuery', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('should not read the repository without a Tenant ID', async () => {
    expect(await getSourceSyncStatusQuery('')).toMatchObject({ success: false });
    expect(repo.getStatus).not.toHaveBeenCalled();
  });

  it('should return the status of the Tenant', async () => {
    repo.getStatus.mockResolvedValue(status);

    expect(await getSourceSyncStatusQuery('tenant-1')).toEqual({ success: true, data: status });
    expect(repo.getStatus).toHaveBeenCalledWith('tenant-1');
  });

  it('should return null when nothing has been synced yet', async () => {
    repo.getStatus.mockResolvedValue(undefined);

    expect(await getSourceSyncStatusQuery('tenant-1')).toEqual({ success: true, data: null });
  });
});
