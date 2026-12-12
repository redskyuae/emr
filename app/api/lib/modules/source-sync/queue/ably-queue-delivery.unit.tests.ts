import { describe, expect, it } from 'vitest';

import { decodeAblyQueueDelivery, settlementFor } from './ably-queue-delivery';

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
