/** Where Source Sync reads its Ably Queue from, and which Tenant the changes belong to. */
export type SourceSyncQueueSettings = {
  queueName: string;
  tenantId: string;
  clientFilter: string | undefined;
  logPayload: boolean;
  credentials: { username: string; password: string };
  endpoint: { hostname: string; port: number; vhost: string };
};

/** What the Ably webhook route needs: the Tenant, the batch filter and the key Ably signs with. */
export type SourceSyncWebhookSettings = {
  tenantId: string;
  clientFilter: string | undefined;
  logPayload: boolean;
  signingKey: { name: string; secret: string };
};

type Environment = Record<string, string | undefined>;

function required(env: Environment, name: string) {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

/** Ably queue credentials are the key itself: its name is the user, its secret the password. */
function keyCredentials(key: string) {
  const separator = key.indexOf(':');
  if (separator <= 0 || separator === key.length - 1) {
    throw new Error('ABLY_API_KEY must look like <appId>.<keyId>:<secret>');
  }
  return { username: key.slice(0, separator), password: key.slice(separator + 1) };
}

/** Accepts the endpoint as the dashboard shows it or as a bare host; Ably uses TLS on 5671. */
function queueEndpoint(value: string) {
  const url = new URL(value.includes('://') ? value : `amqps://${value}`);
  const vhost = decodeURIComponent(url.pathname.replace(/^\//, '')) || 'shared';
  return { hostname: url.hostname, port: Number(url.port) || 5671, vhost };
}

/**
 * Reads the Source Sync settings from the environment (see docs/source-sync.md). Throws naming
 * the first missing or malformed setting; the error never carries the key's secret.
 */
export function readSourceSyncQueueSettings(
  env: Environment = process.env
): SourceSyncQueueSettings {
  return {
    queueName: required(env, 'ABLY_SYNC_QUEUE'),
    tenantId: required(env, 'SOURCE_SYNC_TENANT_ID'),
    clientFilter: env.SOURCE_SYNC_CLIENT?.trim() || undefined,
    logPayload: env.SOURCE_SYNC_LOG_PAYLOAD?.trim().toLowerCase() === 'true',
    credentials: keyCredentials(required(env, 'ABLY_API_KEY')),
    endpoint: queueEndpoint(required(env, 'ABLY_QUEUE_ENDPOINT')),
  };
}

/**
 * Reads the settings the Ably webhook route needs (see docs/source-sync.md): no queue, since Ably
 * posts each message to the route. The webhook rule signs with ABLY_API_KEY. Throws naming the
 * first missing or malformed setting; the error never carries the key's secret.
 */
export function readSourceSyncWebhookSettings(
  env: Environment = process.env
): SourceSyncWebhookSettings {
  const { username, password } = keyCredentials(required(env, 'ABLY_API_KEY'));

  return {
    tenantId: required(env, 'SOURCE_SYNC_TENANT_ID'),
    clientFilter: env.SOURCE_SYNC_CLIENT?.trim() || undefined,
    logPayload: env.SOURCE_SYNC_LOG_PAYLOAD?.trim().toLowerCase() === 'true',
    signingKey: { name: username, secret: password },
  };
}
