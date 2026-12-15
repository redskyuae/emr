import { describe, expect, it } from 'vitest';

import {
  decodeAblyQueueDelivery,
  decodeAblyWebhookRequest,
  settlementFor,
} from './ably-queue-delivery';

const payload = { sourceId: 901, sourceVersion: 3, operation: 'upsert' };

function enveloped(envelope: unknown) {
  return { content: Buffer.from(JSON.stringify(envelope)), properties: { headers: {} } };
}

describe('decodeAblyQueueDelivery', () => {
  it('should read an enveloped delivery and decode JSON-encoded data', async () => {
    const delivery = enveloped({
      source: 'channel.message',
      appId: 'FPp9mA',
      channel: 'MVC:Dhathrigram:visits',
      site: 'eu-west-1-A',
      ruleId: '1-a2Bc',
      messages: [{ id: '901:3', name: 'visit', data: JSON.stringify(payload), encoding: 'json' }],
    });

    expect(await decodeAblyQueueDelivery(delivery)).toEqual({
      success: true,
      messages: [{ id: '901:3', name: 'visit', data: payload, channel: 'MVC:Dhathrigram:visits' }],
    });
  });

  it('should keep string data without an encoding as a string for the handler to parse', async () => {
    const delivery = enveloped({
      source: 'channel.message',
      channel: 'visits',
      messages: [{ id: 'm-1', data: JSON.stringify(payload) }],
    });

    const result = await decodeAblyQueueDelivery(delivery);

    expect(result).toMatchObject({ success: true, messages: [{ data: JSON.stringify(payload) }] });
  });

  it('should read a non-enveloped delivery from its X-ABLY headers', async () => {
    const delivery = {
      content: Buffer.from(JSON.stringify(payload)),
      properties: {
        headers: {
          'X-ABLY-ENVELOPE-SOURCE': 'channel.message',
          'X-ABLY-ENVELOPE-CHANNEL': 'MVC:Dhathrigram:visits',
          'X-ABLY-MESSAGE-ID': '901:3',
          'X-ABLY-MESSAGE-NAME': 'visit',
          'X-ABLY-MESSAGE-ENCODING': 'json',
        },
      },
    };

    expect(await decodeAblyQueueDelivery(delivery)).toEqual({
      success: true,
      messages: [{ id: '901:3', name: 'visit', data: payload, channel: 'MVC:Dhathrigram:visits' }],
    });
  });

  it('should refuse a presence delivery', async () => {
    const delivery = enveloped({ source: 'channel.presence', channel: 'visits', messages: [] });

    expect(await decodeAblyQueueDelivery(delivery)).toEqual({
      success: false,
      error: 'Queue delivery from channel.presence is not a channel message.',
    });
  });

  it('should refuse a body that is not an Ably envelope', async () => {
    expect(await decodeAblyQueueDelivery(enveloped(payload))).toEqual({
      success: false,
      error: 'Queue delivery is not an Ably message envelope.',
    });
  });

  it.each(['MRN MF1234', 'jane.doe', 'channel.jane'])(
    'should not repeat the source %s, which is not an Ably source',
    async (source) => {
      const delivery = enveloped({ source, channel: 'visits', messages: [] });

      expect(await decodeAblyQueueDelivery(delivery)).toEqual({
        success: false,
        error: 'Queue delivery from an unrecognised source is not a channel message.',
      });
    }
  );

  it('should report a body that is not JSON by error type, without its content', async () => {
    const delivery = { content: Buffer.from('{"mrn":"MF1234",'), properties: {} };

    expect(await decodeAblyQueueDelivery(delivery)).toEqual({
      success: false,
      error: 'Queue delivery could not be decoded (SyntaxError).',
    });
  });
});

describe('settlementFor', () => {
  it('should acknowledge a delivery with no failures', () => {
    expect(settlementFor([])).toBe('ack');
    expect(settlementFor(['ack', 'ack'])).toBe('ack');
  });

  it('should dead-letter a delivery with a permanent failure', () => {
    expect(settlementFor(['ack', 'dead-letter'])).toBe('dead-letter');
  });

  it('should requeue a delivery with a retryable failure, even beside a permanent one', () => {
    expect(settlementFor(['dead-letter', 'requeue', 'ack'])).toBe('requeue');
  });
});

describe('decodeAblyWebhookRequest', () => {
  const item = (channelId: string, messages: unknown[], source = 'channel.message') => ({
    webhookId: 'ABcDEf',
    source,
    serial: 'a7bcdEFghIjklm123456789:4',
    timestamp: 1562124922426,
    name: source,
    data: { channelId, site: 'eu-west-1-A', messages },
  });

  it('should read every message of a batched request, with its channel', async () => {
    const request = enveloped({
      items: [
        item('sync-patients', [{ id: 'm-1', data: JSON.stringify(payload), encoding: 'json' }]),
        item('sync-visits', [{ id: 'm-2', name: 'visit', data: 'raw' }]),
      ],
    });

    expect(await decodeAblyWebhookRequest(request)).toEqual({
      success: true,
      messages: [
        { id: 'm-1', name: undefined, data: payload, channel: 'sync-patients' },
        { id: 'm-2', name: 'visit', data: 'raw', channel: 'sync-visits' },
      ],
    });
  });

  it('should read a single enveloped request as a queue envelope is read', async () => {
    const request = enveloped({
      source: 'channel.message',
      channel: 'sync',
      messages: [{ id: 'm-1', data: JSON.stringify(payload) }],
    });

    expect(await decodeAblyWebhookRequest(request)).toEqual({
      success: true,
      messages: [{ id: 'm-1', name: undefined, data: JSON.stringify(payload), channel: 'sync' }],
    });
  });

  it('should read a non-enveloped request from its X-Ably headers', async () => {
    const request = {
      content: Buffer.from(JSON.stringify(payload)),
      properties: {
        headers: {
          'x-ably-envelope-source': 'channel.message',
          'x-ably-envelope-channel': 'sync',
          'x-ably-message-id': 'm-1',
        },
      },
    };

    expect(await decodeAblyWebhookRequest(request)).toMatchObject({
      success: true,
      messages: [{ id: 'm-1', data: JSON.stringify(payload), channel: 'sync' }],
    });
  });

  it('should refuse a batch item that is not a channel message, naming only its source', async () => {
    const request = enveloped({ items: [item('sync', [], 'channel.presence')] });

    expect(await decodeAblyWebhookRequest(request)).toEqual({
      success: false,
      error: 'Webhook request from channel.presence is not a channel message.',
    });
  });

  it('should refuse a batch item without messages', async () => {
    expect(
      await decodeAblyWebhookRequest(enveloped({ items: [{ source: 'channel.message' }] }))
    ).toEqual({
      success: false,
      error: 'Webhook request is not an Ably message envelope.',
    });
  });

  it('should refuse a body that is not JSON without quoting it', async () => {
    const request = { content: Buffer.from('MRN DM1739 not json'), properties: { headers: {} } };

    expect(await decodeAblyWebhookRequest(request)).toEqual({
      success: false,
      error: 'Webhook request could not be decoded (SyntaxError).',
    });
  });
});
