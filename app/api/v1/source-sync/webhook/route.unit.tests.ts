import { createHmac } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { applySourceSyncWebhookCommand } from '@/app/api/lib/modules/source-sync/commands/apply-source-sync-webhook-command';
import { emptySourceSyncStats } from '@/app/api/lib/modules/source-sync/queue/source-sync-queue-processor';
import { POST } from './route';

vi.mock('@/app/api/lib/modules/source-sync/commands/apply-source-sync-webhook-command', () => ({
  applySourceSyncWebhookCommand: vi.fn(),
}));

const applyCommand = vi.mocked(applySourceSyncWebhookCommand);
const SECRET = 'not-a-real-secret';
const settingsEnv = {
  ABLY_API_KEY: `FPp9mA.key1:${SECRET}`,
  SOURCE_SYNC_TENANT_ID: 'tenant-1',
  SOURCE_SYNC_CLIENT: 'AyurvedicTest',
};
const BODY = JSON.stringify({ items: [] });

function request(
  body = BODY,
  { secret = SECRET, key = 'FPp9mA.key1', contentType = 'application/json' } = {}
) {
  const signature = createHmac('sha256', secret).update(body).digest('base64');
  return new Request('http://localhost/api/v1/source-sync/webhook', {
    method: 'POST',
    body,
    headers: { 'content-type': contentType, 'x-ably-key': key, 'x-ably-signature': signature },
  });
}

function outcome(settlement: 'ack' | 'requeue' | 'dead-letter') {
  return {
    success: true as const,
    data: { settlement, messages: 1, stats: emptySourceSyncStats() },
  };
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

describe('Source Sync webhook route', () => {
  it('should name a missing setting with a 503 and apply nothing', async () => {
    vi.stubEnv('SOURCE_SYNC_TENANT_ID', '');

    const response = await POST(request());

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ message: 'SOURCE_SYNC_TENANT_ID is required' });
    expect(applyCommand).not.toHaveBeenCalled();
  });

  it.each([
    ['another secret', { secret: 'wrong' }],
    ['another key', { key: 'FPp9mA.key2' }],
  ])('should refuse a request signed with %s', async (_, signing) => {
    const response = await POST(request(BODY, signing));

    expect(response.status).toBe(401);
    expect(applyCommand).not.toHaveBeenCalled();
  });

  it('should refuse an unsigned request', async () => {
    const response = await POST(
      new Request('http://localhost/api/v1/source-sync/webhook', { method: 'POST', body: BODY })
    );

    expect(response.status).toBe(401);
    expect(applyCommand).not.toHaveBeenCalled();
  });

  it.each(['application/x-msgpack', 'Application/X-Msgpack'])(
    'should refuse MessagePack sent as %s with a 415',
    async (contentType) => {
      const response = await POST(request(BODY, { contentType }));

      expect(response.status).toBe(415);
      expect(applyCommand).not.toHaveBeenCalled();
    }
  );

  it('should apply a signed request and answer 200 with what it applied', async () => {
    applyCommand.mockResolvedValue(outcome('ack'));

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ data: { settlement: 'ack', messages: 1 } });
    const [settings, delivery, run] = applyCommand.mock.calls[0];
    expect(settings).toMatchObject({ tenantId: 'tenant-1', clientFilter: 'AyurvedicTest' });
    expect(delivery.content.toString('utf8')).toBe(BODY);
    expect(delivery.properties.headers).toMatchObject({ 'x-ably-key': 'FPp9mA.key1' });
    expect(run.stopApplyingAt).toBeGreaterThan(Date.now());
  });

  it('should answer 503 so Ably retries when a record may apply later', async () => {
    applyCommand.mockResolvedValue(outcome('requeue'));

    const response = await POST(request());

    expect(response.status).toBe(503);
  });

  it('should answer 422, which Ably does not retry, when a record can never apply', async () => {
    applyCommand.mockResolvedValue(outcome('dead-letter'));

    const response = await POST(request());

    expect(response.status).toBe(422);
  });

  it("should pass the command's refusal through with its status", async () => {
    applyCommand.mockResolvedValue({
      success: false,
      status: 400,
      errors: ['Webhook request is not an Ably message envelope.'],
    });

    const response = await POST(request());

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      message: 'Webhook request is not an Ably message envelope.',
    });
  });

  it('should answer 502 so Ably retries when applying throws', async () => {
    applyCommand.mockRejectedValue(new Error('connection terminated'));

    const response = await POST(request());

    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({
      message: 'Source Sync webhook failed. Ably will retry.',
    });
  });
});
