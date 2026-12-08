import { beforeEach, describe, expect, it, vi } from 'vitest';

import { applyVisitSyncCommand } from '../../app/api/lib/modules/visit-sync/commands/apply-visit-sync-command';
import { handleVisitSyncMessage } from './visit-sync-message-handler';

vi.mock('../../app/api/lib/modules/visit-sync/commands/apply-visit-sync-command', () => ({
  applyVisitSyncCommand: vi.fn(),
}));

const apply = vi.mocked(applyVisitSyncCommand);
const context = { tenantId: 'tenant-1', timeZone: 'Asia/Dubai' };
const payload = {
  sourceId: 901,
  sourceVersion: 3,
  hash: 'a'.repeat(64),
  operation: 'upsert',
  data: { mrn: 'DH-1042' },
};

beforeEach(() => {
  vi.resetAllMocks();
});

describe('handleVisitSyncMessage', () => {
  it('should apply an object payload and log its outcome without Visit content', async () => {
    apply.mockResolvedValue({
      success: true,
      data: { outcome: 'created', sourceId: 901, visitId: 70 },
    });

    const record = await handleVisitSyncMessage({ id: 'msg-1', data: payload }, context);

    expect(apply).toHaveBeenCalledWith(payload, context);
    expect(record).toEqual({
      level: 'info',
      retryable: false,
      ablyMessageId: 'msg-1',
      sourceId: 901,
      sourceVersion: 3,
      operation: 'upsert',
      outcome: 'created',
      visitId: 70,
      errors: [],
    });
    expect(JSON.stringify(record)).not.toContain('DH-1042');
  });

  it('should decode a JSON string payload', async () => {
    apply.mockResolvedValue({
      success: true,
      data: { outcome: 'updated', sourceId: 901, visitId: 70 },
    });

    await handleVisitSyncMessage({ id: 'msg-1', data: JSON.stringify(payload) }, context);

    expect(apply).toHaveBeenCalledWith(payload, context);
  });

  it('should pass a non-JSON string through for validation to reject', async () => {
    apply.mockResolvedValue({ success: false, errors: ['bad'], status: 400 });

    const record = await handleVisitSyncMessage({ data: 'not json' }, context);

    expect(apply).toHaveBeenCalledWith('not json', context);
    expect(record).toMatchObject({
      level: 'error',
      outcome: 'failed',
      ablyMessageId: null,
      sourceId: null,
      errors: ['bad'],
    });
  });

  it('should not retry a permanent failure', async () => {
    apply.mockResolvedValue({ success: false, errors: ['No Patient'], status: 422 });

    expect(await handleVisitSyncMessage({ data: payload }, context)).toMatchObject({
      outcome: 'failed',
      retryable: false,
    });
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('should retry a conflict and succeed on a later attempt', async () => {
    apply
      .mockResolvedValueOnce({ success: false, errors: ['retry'], status: 409 })
      .mockResolvedValueOnce({
        success: true,
        data: { outcome: 'updated', sourceId: 901, visitId: 70 },
      });

    expect(await handleVisitSyncMessage({ data: payload }, context)).toMatchObject({
      outcome: 'updated',
    });
    expect(apply).toHaveBeenCalledTimes(2);
  });

  it('should give up on a conflict after three attempts', async () => {
    apply.mockResolvedValue({ success: false, errors: ['retry'], status: 409 });

    expect(await handleVisitSyncMessage({ data: payload }, context)).toMatchObject({
      outcome: 'failed',
      retryable: true,
      errors: ['retry'],
    });
    expect(apply).toHaveBeenCalledTimes(3);
  });

  it('should report a thrown error as retryable instead of stopping the worker', async () => {
    apply.mockRejectedValue(new Error('connection lost'));

    expect(await handleVisitSyncMessage({ data: payload }, context)).toMatchObject({
      level: 'error',
      outcome: 'failed',
      retryable: true,
      errors: ['connection lost'],
    });
  });
});
