import { describe, expect, it } from 'vitest';

import {
  readSourceSyncQueueSettings,
  readSourceSyncWebhookSettings,
} from './source-sync-queue-settings';

const env = {
  ABLY_API_KEY: 'FPp9mA.key1:not-a-real-secret',
  ABLY_QUEUE_ENDPOINT: 'amqps://eu-west-1-a-queue.ably.io:5671/shared',
  ABLY_SYNC_QUEUE: ' FPp9mA:AyurvedicTest ',
  SOURCE_SYNC_TENANT_ID: 'tenant-1',
};

describe('readSourceSyncQueueSettings', () => {
  it('should read the queue, Tenant, credentials and endpoint', () => {
    expect(readSourceSyncQueueSettings(env)).toEqual({
      queueName: 'FPp9mA:AyurvedicTest',
      tenantId: 'tenant-1',
      clientFilter: undefined,
      logPayload: false,
      credentials: { username: 'FPp9mA.key1', password: 'not-a-real-secret' },
      endpoint: { hostname: 'eu-west-1-a-queue.ably.io', port: 5671, vhost: 'shared' },
    });
  });

  it('should accept a bare host and read the optional settings', () => {
    expect(
      readSourceSyncQueueSettings({
        ...env,
        ABLY_QUEUE_ENDPOINT: 'eu-west-1-a-queue.ably.io',
        SOURCE_SYNC_CLIENT: 'AyurvedicTest',
        SOURCE_SYNC_LOG_PAYLOAD: 'TRUE',
      })
    ).toMatchObject({
      clientFilter: 'AyurvedicTest',
      logPayload: true,
      endpoint: { hostname: 'eu-west-1-a-queue.ably.io', port: 5671, vhost: 'shared' },
    });
  });

  it.each(['ABLY_SYNC_QUEUE', 'SOURCE_SYNC_TENANT_ID', 'ABLY_API_KEY', 'ABLY_QUEUE_ENDPOINT'])(
    'should name a missing %s',
    (name) => {
      expect(() => readSourceSyncQueueSettings({ ...env, [name]: ' ' })).toThrow(
        `${name} is required`
      );
    }
  );

  it('should reject a key without a secret, without repeating the key', () => {
    expect(() => readSourceSyncQueueSettings({ ...env, ABLY_API_KEY: 'FPp9mA.key1' })).toThrow(
      'ABLY_API_KEY must look like <appId>.<keyId>:<secret>'
    );
  });
});

describe('readSourceSyncWebhookSettings', () => {
  const webhookEnv = {
    ABLY_API_KEY: 'FPp9mA.key1:not-a-real-secret',
    SOURCE_SYNC_TENANT_ID: 'tenant-1',
  };

  it('should read the Tenant and the signing key without needing a queue', () => {
    expect(readSourceSyncWebhookSettings(webhookEnv)).toEqual({
      tenantId: 'tenant-1',
      clientFilter: undefined,
      logPayload: false,
      signingKey: { name: 'FPp9mA.key1', secret: 'not-a-real-secret' },
    });
  });

  it.each(['SOURCE_SYNC_TENANT_ID', 'ABLY_API_KEY'])('should name a missing %s', (name) => {
    expect(() => readSourceSyncWebhookSettings({ ...webhookEnv, [name]: ' ' })).toThrow(
      `${name} is required`
    );
  });

  it('should refuse a malformed key without repeating it', () => {
    expect(() =>
      readSourceSyncWebhookSettings({ ...webhookEnv, ABLY_API_KEY: 'no-separator' })
    ).toThrow('ABLY_API_KEY must look like <appId>.<keyId>:<secret>');
  });
});
