import { beforeEach, describe, expect, it, vi } from 'vitest';

import { processChannelMessages } from '../queue/source-sync-queue-processor';
import { validateSourceSyncWebhook } from '../validator/apply-source-sync-webhook-validator';
import { applySourceSyncWebhookCommand } from './apply-source-sync-webhook-command';

vi.mock('../validator/apply-source-sync-webhook-validator', () => ({
  validateSourceSyncWebhook: vi.fn(),
}));
vi.mock('../queue/source-sync-queue-processor', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../queue/source-sync-queue-processor')>()),
  processChannelMessages: vi.fn(),
}));

const validate = vi.mocked(validateSourceSyncWebhook);
const applyMessages = vi.mocked(processChannelMessages);
const settings = {
  tenantId: 'tenant-1',
  clientFilter: 'AyurvedicTest',
  logPayload: false,
  signingKey: { name: 'FPp9mA.key1', secret: 'not-a-real-secret' },
};
const request = { content: Buffer.from('{}'), properties: { headers: {} } };
const context = { tenantId: 'tenant-1', timeZone: 'Asia/Kolkata' };
const log = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
});

describe('applySourceSyncWebhookCommand', () => {
  it('should validate first and apply nothing when the request is refused', async () => {
    validate.mockResolvedValue({ success: false, status: 400, errors: ['bad'] });

    expect(
      await applySourceSyncWebhookCommand(settings, request, { log, webhookRequest: 'req-1' })
    ).toEqual({ success: false, status: 400, errors: ['bad'] });
    expect(validate).toHaveBeenCalledWith(settings, request);
    expect(applyMessages).not.toHaveBeenCalled();
  });

  it('should apply the decoded messages to the Tenant and report the settlement', async () => {
    const messages = [{ data: 'a' }, { data: 'b' }];
    validate.mockResolvedValue({ success: true, data: { context, messages } });
    applyMessages.mockResolvedValue('ack');

    const result = await applySourceSyncWebhookCommand(settings, request, {
      log,
      webhookRequest: 'req-1',
      stopApplyingAt: 1234,
    });

    expect(result).toMatchObject({
      success: true,
      data: { settlement: 'ack', messages: 2, stats: { deliveries: 1 } },
    });
    expect(applyMessages).toHaveBeenCalledWith(
      expect.objectContaining({
        context,
        log,
        stopApplyingAt: 1234,
        logPayload: false,
        clientFilter: 'AyurvedicTest',
      }),
      { webhookRequest: 'req-1' },
      messages
    );
  });

  it('should let an unexpected error from applying the messages propagate', async () => {
    const error = new Error('connection terminated');
    validate.mockResolvedValue({ success: true, data: { context, messages: [{ data: 'a' }] } });
    applyMessages.mockRejectedValue(error);

    await expect(
      applySourceSyncWebhookCommand(settings, request, { log, webhookRequest: 'req-1' })
    ).rejects.toBe(error);
  });
});
