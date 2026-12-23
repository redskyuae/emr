import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { drainSourceSyncQueueCommand } from '@/app/api/lib/modules/source-sync/commands/drain-source-sync-queue-command';
import { emptySourceSyncStats } from '@/app/api/lib/modules/source-sync/queue/source-sync-queue-processor';
import { GET } from './route';

vi.mock('@/app/api/lib/modules/source-sync/commands/drain-source-sync-queue-command', () => ({
  drainSourceSyncQueueCommand: vi.fn(),
}));

const drainCommand = vi.mocked(drainSourceSyncQueueCommand);
const SECRET = 'cron-secret-for-tests';
const settingsEnv = {
  ABLY_API_KEY: 'FPp9mA.key1:not-a-real-secret',
  ABLY_QUEUE_ENDPOINT: 'amqps://queue.example.test:5671/shared',
  ABLY_SYNC_QUEUE: 'FPp9mA:AyurvedicTest',
  SOURCE_SYNC_TENANT_ID: 'tenant-1',
  CRON_SECRET: SECRET,
};

function request(authorization?: string) {
  return new Request('http://localhost/api/v1/source-sync/drain', {
    headers: authorization ? { authorization } : {},
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  for (const [name, value] of Object.entries(settingsEnv)) vi.stubEnv(name, value);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('Source Sync drain route', () => {
  it('should refuse every call while CRON_SECRET is not set', async () => {
    vi.stubEnv('CRON_SECRET', '');

    const response = await GET(request(`Bearer ${SECRET}`));

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      message: 'Source Sync drain is not configured.',
    });
    expect(drainCommand).not.toHaveBeenCalled();
  });

  it.each([undefined, 'Bearer wrong', SECRET, `Bearer ${SECRET}x`])(
    'should refuse the authorization %s',
    async (authorization) => {
      const response = await GET(request(authorization));

      expect(response.status).toBe(401);
      expect(drainCommand).not.toHaveBeenCalled();
    }
  );

  it('should name a missing Source Sync setting', async () => {
    vi.stubEnv('ABLY_SYNC_QUEUE', '');

    const response = await GET(request(`Bearer ${SECRET}`));

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ message: 'ABLY_SYNC_QUEUE is required' });
  });

  it('should drain with a deadline inside the function time limit and return what it applied', async () => {
    const data = {
      ran: true as const,
      stoppedBy: 'empty' as const,
      waitingAtStart: 1,
      stats: emptySourceSyncStats(),
    };
    drainCommand.mockResolvedValue({ success: true, data });
    const before = Date.now();

    const response = await GET(request(`Bearer ${SECRET}`));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data });
    const [settings, { deadline }] = drainCommand.mock.calls[0];
    expect(settings).toMatchObject({ queueName: 'FPp9mA:AyurvedicTest', tenantId: 'tenant-1' });
    expect(deadline - before).toBeGreaterThanOrEqual(40_000);
    expect(deadline - before).toBeLessThan(45_000);
  });

  it('should pass on the command’s failure status', async () => {
    drainCommand.mockResolvedValue({
      success: false,
      errors: ['Tenant tenant-1 was not found.'],
      status: 503,
    });

    const response = await GET(request(`Bearer ${SECRET}`));

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ message: 'Tenant tenant-1 was not found.' });
  });

  it('should answer 502 without the error message when Ably or the database is unreachable', async () => {
    drainCommand.mockRejectedValue(new Error('connect ECONNREFUSED with Patient Asha'));

    const response = await GET(request(`Bearer ${SECRET}`));

    expect(response.status).toBe(502);
    const body = JSON.stringify(await response.json());
    expect(body).toContain('Source Sync drain failed. It will run again.');
    expect(body).not.toContain('Asha');
  });
});
