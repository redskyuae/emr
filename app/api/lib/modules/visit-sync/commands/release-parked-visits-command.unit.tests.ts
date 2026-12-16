import { beforeEach, describe, expect, it, vi } from 'vitest';

import { visitSyncRepository } from '../repository/visit-sync-repository';
import { applyVisitSyncCommand } from './apply-visit-sync-command';
import { releaseParkedVisitsCommand } from './release-parked-visits-command';

vi.mock('../repository/visit-sync-repository', () => ({
  visitSyncRepository: { findParkedVisitsForPatient: vi.fn() },
}));
vi.mock('./apply-visit-sync-command', () => ({ applyVisitSyncCommand: vi.fn() }));

const repo = vi.mocked(visitSyncRepository);
const apply = vi.mocked(applyVisitSyncCommand);
const context = { tenantId: 'tenant-1', timeZone: 'Asia/Dubai' };

beforeEach(() => {
  vi.resetAllMocks();
});

describe('releaseParkedVisitsCommand', () => {
  it('should reject an invalid Patient source id without reading parked Visits', async () => {
    expect(await releaseParkedVisitsCommand(0, null, context)).toEqual({
      success: false,
      errors: ['patientSourceId must be a positive integer.'],
      status: 400,
    });
    expect(repo.findParkedVisitsForPatient).not.toHaveBeenCalled();
  });

  it('should apply each parked Visit in order and report each result', async () => {
    repo.findParkedVisitsForPatient.mockResolvedValue([
      { sourceId: 901, message: { sourceId: 901 } },
      { sourceId: 902, message: { sourceId: 902 } },
    ]);
    apply
      .mockResolvedValueOnce({
        success: true,
        data: { outcome: 'created', sourceId: 901, visitId: 70 },
      })
      .mockResolvedValueOnce({ success: false, errors: ['No Doctor'], status: 422 });

    expect(await releaseParkedVisitsCommand(4512, 'MF1234', context)).toEqual({
      success: true,
      data: [
        {
          sourceId: 901,
          success: true,
          outcome: { outcome: 'created', sourceId: 901, visitId: 70 },
        },
        { sourceId: 902, success: false, errors: ['No Doctor'], status: 422 },
      ],
    });
    expect(repo.findParkedVisitsForPatient).toHaveBeenCalledWith('tenant-1', 4512, 'MF1234');
    expect(apply.mock.calls.map(([message]) => message)).toEqual([
      { sourceId: 901 },
      { sourceId: 902 },
    ]);
  });

  it('should let an unexpected error through and stop releasing', async () => {
    const failure = new Error('connection lost');
    repo.findParkedVisitsForPatient.mockResolvedValue([
      { sourceId: 901, message: { sourceId: 901 } },
      { sourceId: 902, message: { sourceId: 902 } },
    ]);
    apply.mockRejectedValueOnce(failure);

    await expect(releaseParkedVisitsCommand(4512, 'MF1234', context)).rejects.toBe(failure);
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('should succeed with nothing to release', async () => {
    repo.findParkedVisitsForPatient.mockResolvedValue([]);

    expect(await releaseParkedVisitsCommand(4512, null, context)).toEqual({
      success: true,
      data: [],
    });
    expect(apply).not.toHaveBeenCalled();
  });
});
