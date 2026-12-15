import { createHmac } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { isSignedByAbly } from './ably-webhook-signature';

const signingKey = { name: 'FPp9mA.key1', secret: 'not-a-real-secret' };
const body = Buffer.from('{"items":[]}');
const sign = (content: Buffer, secret = signingKey.secret) =>
  createHmac('sha256', secret).update(content).digest('base64');

describe('isSignedByAbly', () => {
  it.each(['FPp9mA.key1', 'key1'])('should accept a body signed by the key named %s', (key) => {
    expect(isSignedByAbly(body, { key, signature: sign(body) }, signingKey)).toBe(true);
  });

  it.each([
    ['another key', { key: 'FPp9mA.key2', signature: sign(body) }],
    ['no key', { key: null, signature: sign(body) }],
    ['no signature', { key: 'FPp9mA.key1', signature: null }],
    ['another secret', { key: 'FPp9mA.key1', signature: sign(body, 'other') }],
    ['a changed body', { key: 'FPp9mA.key1', signature: sign(Buffer.from('{"items":[1]}')) }],
    ['a malformed signature', { key: 'FPp9mA.key1', signature: 'not base64!' }],
  ])('should refuse %s', (_, headers) => {
    expect(isSignedByAbly(body, headers, signingKey)).toBe(false);
  });
});
