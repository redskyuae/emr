import { beforeEach, describe, expect, it, vi } from 'vitest';

import { tenantRepository } from '../../tenant/repository/tenant-repository';
import { validateSourceSyncWebhook } from './apply-source-sync-webhook-validator';

vi.mock('../../tenant/repository/tenant-repository', () => ({
  tenantRepository: { getTenantById: vi.fn() },
}));

const getTenant = vi.mocked(tenantRepository.getTenantById);
const settings = { tenantId: 'tenant-1' };

function request(body: unknown) {
  return { content: Buffer.from(JSON.stringify(body)), properties: { headers: {} } };
}

const batched = request({
  items: [
    {
      source: 'channel.message',
      data: { channelId: 'sync', messages: [{ id: 'm-1', data: '{"type":"patients"}' }] },
    },
  ],
});

beforeEach(() => {
  vi.resetAllMocks();
});

describe('validateSourceSyncWebhook', () => {
  it('should decode the messages and resolve the Tenant and its time zone', async () => {
    getTenant.mockResolvedValue({ id: 'tenant-1', timeZone: 'Asia/Kolkata' } as never);

    expect(await validateSourceSyncWebhook(settings, batched)).toEqual({
      success: true,
      data: {
        context: { tenantId: 'tenant-1', timeZone: 'Asia/Kolkata' },
        messages: [{ id: 'm-1', name: undefined, data: '{"type":"patients"}', channel: 'sync' }],
      },
    });
    expect(getTenant).toHaveBeenCalledWith('tenant-1');
  });

  it('should refuse a body that is not an Ably envelope with a 400, without reading the Tenant', async () => {
    expect(await validateSourceSyncWebhook(settings, request({ hello: 'world' }))).toEqual({
      success: false,
      status: 400,
      errors: ['Webhook request is not an Ably message envelope.'],
    });
    expect(getTenant).not.toHaveBeenCalled();
  });

  it('should refuse a Tenant that does not exist with a 503', async () => {
    getTenant.mockResolvedValue(undefined);

    expect(await validateSourceSyncWebhook(settings, batched)).toEqual({
      success: false,
      status: 503,
      errors: ['Tenant tenant-1 was not found.'],
    });
  });
});
