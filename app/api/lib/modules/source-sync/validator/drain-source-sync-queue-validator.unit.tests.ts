import { beforeEach, describe, expect, it, vi } from 'vitest';

import { tenantRepository } from '../../tenant/repository/tenant-repository';
import { validateSourceSyncDrain } from './drain-source-sync-queue-validator';

vi.mock('../../tenant/repository/tenant-repository', () => ({
  tenantRepository: { getTenantById: vi.fn() },
}));

const getTenant = vi.mocked(tenantRepository.getTenantById);
const settings = { queueName: 'FPp9mA:AyurvedicTest', tenantId: 'tenant-1' };
const later = () => Date.now() + 40_000;

beforeEach(() => {
  vi.resetAllMocks();
});

describe('validateSourceSyncDrain', () => {
  it('should resolve the Tenant and its time zone', async () => {
    getTenant.mockResolvedValue({ id: 'tenant-1', timeZone: 'Asia/Kolkata' } as never);

    expect(await validateSourceSyncDrain(settings, later())).toEqual({
      success: true,
      data: { tenantId: 'tenant-1', timeZone: 'Asia/Kolkata' },
    });
    expect(getTenant).toHaveBeenCalledWith('tenant-1');
  });

  it('should refuse a Tenant that does not exist', async () => {
    getTenant.mockResolvedValue(undefined);

    expect(await validateSourceSyncDrain(settings, later())).toEqual({
      success: false,
      errors: ['Tenant tenant-1 was not found.'],
      status: 503,
    });
  });

  it.each([
    [{ ...settings, queueName: ' ' }, 'ABLY_SYNC_QUEUE is required'],
    [{ ...settings, tenantId: '' }, 'SOURCE_SYNC_TENANT_ID is required'],
  ])('should refuse a missing setting without looking up the Tenant', async (input, error) => {
    expect(await validateSourceSyncDrain(input, later())).toEqual({
      success: false,
      errors: [error],
      status: 503,
    });
    expect(getTenant).not.toHaveBeenCalled();
  });

  it.each([Number.NaN, 0])('should refuse a deadline that has passed (%s)', async (deadline) => {
    expect(await validateSourceSyncDrain(settings, deadline)).toEqual({
      success: false,
      errors: ['The drain deadline must be in the future.'],
      status: 400,
    });
    expect(getTenant).not.toHaveBeenCalled();
  });
});
