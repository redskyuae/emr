import { createHmac, timingSafeEqual } from 'node:crypto';

import type { SourceSyncWebhookSettings } from './source-sync-queue-settings';

/**
 * Whether Ably signed this webhook request with the configured key: `X-Ably-Key` names the key
 * (its full `<appId>.<keyId>` name, or just the key id) and `X-Ably-Signature` is the base64
 * HMAC-SHA256 of the raw body under the key's secret. Compared in constant time.
 */
export function isSignedByAbly(
  body: Buffer,
  headers: { key: string | null; signature: string | null },
  signingKey: SourceSyncWebhookSettings['signingKey']
) {
  const keyId = signingKey.name.slice(signingKey.name.indexOf('.') + 1);
  if (!headers.signature || (headers.key !== signingKey.name && headers.key !== keyId)) {
    return false;
  }

  const expected = createHmac('sha256', signingKey.secret).update(body).digest();
  const given = Buffer.from(headers.signature, 'base64');

  return given.length === expected.length && timingSafeEqual(given, expected);
}
