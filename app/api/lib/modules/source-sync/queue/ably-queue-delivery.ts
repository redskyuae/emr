import { Message, type InboundMessage } from '@ably/pubsub-server';

/**
 * The parts of an Ably delivery the decoder reads: an AMQP delivery from an Ably Queue, or an
 * Ably webhook request's raw body and headers.
 */
type QueueDelivery = {
  content: Buffer;
  properties: { headers?: Record<string, unknown> };
};

/** One Ably channel message taken out of a queue delivery, with its encoding already decoded. */
type QueuedChannelMessage = {
  id?: string;
  name?: string;
  data?: unknown;
  channel: string | null;
};

type DecodedDelivery =
  { success: true; messages: QueuedChannelMessage[] } | { success: false; error: string };

/** How a decode error names what it could not read. */
type Carrier = 'Queue delivery' | 'Webhook request';

/** What to tell the queue about a delivery once every message in it has been handled. */
type Settlement = 'ack' | 'dead-letter' | 'requeue';

const SETTLEMENT_RANK: Record<Settlement, number> = { ack: 0, 'dead-letter': 1, requeue: 2 };

function header(delivery: QueueDelivery, name: string) {
  const headers = delivery.properties.headers ?? {};
  const key = Object.keys(headers).find((candidate) => candidate.toLowerCase() === name);
  const value = key === undefined ? undefined : headers[key];

  if (Buffer.isBuffer(value)) return value.toString('utf8');
  return typeof value === 'string' ? value : undefined;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * Reads an Ably Queue delivery in either format a queue rule can produce: an enveloped JSON
 * body holding `messages`, or a non-enveloped body that is the message data itself with the
 * message's id, name and encoding in `X-ABLY-*` headers. Ably's own decoder undoes the
 * message `encoding` (json, utf-8, base64) so the data comes out as the publisher sent it.
 */
// The sources an Ably queue rule can forward. Only these are named in an error: decode failures
// are logged, and any other value could be content.
const ABLY_QUEUE_SOURCES = new Set([
  'channel.message',
  'channel.presence',
  'channel.lifecycle',
  'channel.occupancy',
]);

function notChannelMessage(source: unknown, carrier: Carrier): DecodedDelivery {
  const named =
    typeof source === 'string' && ABLY_QUEUE_SOURCES.has(source)
      ? source
      : 'an unrecognised source';

  return { success: false, error: `${carrier} from ${named} is not a channel message.` };
}

function undecodable(error: unknown, carrier: Carrier): DecodedDelivery {
  // The error's type only: a parse error's message quotes the content it failed on.
  const type = error instanceof Error ? error.name : typeof error;
  return { success: false, error: `${carrier} could not be decoded (${type}).` };
}

export function decodeAblyQueueDelivery(delivery: QueueDelivery) {
  return decodeAblyDelivery(delivery, 'Queue delivery');
}

async function decodeAblyDelivery(
  delivery: QueueDelivery,
  carrier: Carrier
): Promise<DecodedDelivery> {
  const source = header(delivery, 'x-ably-envelope-source');

  try {
    if (source !== undefined) {
      if (source !== 'channel.message') {
        return notChannelMessage(source, carrier);
      }

      const message = await Message.fromEncoded({
        id: header(delivery, 'x-ably-message-id'),
        name: header(delivery, 'x-ably-message-name'),
        data: delivery.content.toString('utf8'),
        encoding: header(delivery, 'x-ably-message-encoding'),
      });
      const channel = header(delivery, 'x-ably-envelope-channel') ?? null;

      return { success: true, messages: [{ ...pick(message), channel }] };
    }

    const envelope: unknown = JSON.parse(delivery.content.toString('utf8'));

    if (!isRecord(envelope) || !Array.isArray(envelope.messages)) {
      return { success: false, error: `${carrier} is not an Ably message envelope.` };
    }

    if (envelope.source !== 'channel.message') {
      return notChannelMessage(envelope.source, carrier);
    }

    const messages = await Message.fromEncodedArray(envelope.messages);
    const channel = typeof envelope.channel === 'string' ? envelope.channel : null;

    return { success: true, messages: messages.map((message) => ({ ...pick(message), channel })) };
  } catch (error) {
    return undecodable(error, carrier);
  }
}

/**
 * Reads an Ably webhook request in any format a webhook rule can send: a batch (`items`, each
 * holding its channel's `messages` in `data`), a single enveloped request, or the message data
 * itself with `X-Ably-*` headers. The last two are the shapes an Ably Queue rule produces too.
 */
export async function decodeAblyWebhookRequest(request: QueueDelivery): Promise<DecodedDelivery> {
  if (header(request, 'x-ably-envelope-source') !== undefined) {
    return decodeAblyDelivery(request, 'Webhook request');
  }

  try {
    const body: unknown = JSON.parse(request.content.toString('utf8'));

    if (!isRecord(body) || !Array.isArray(body.items)) {
      return decodeAblyDelivery(request, 'Webhook request');
    }

    const decoded: QueuedChannelMessage[] = [];

    for (const item of body.items) {
      const data = isRecord(item) && isRecord(item.data) ? item.data : null;

      if (!data || !Array.isArray(data.messages)) {
        return { success: false, error: 'Webhook request is not an Ably message envelope.' };
      }

      if (item.source !== 'channel.message') {
        return notChannelMessage(item.source, 'Webhook request');
      }

      const messages = await Message.fromEncodedArray(data.messages);
      const channel = typeof data.channelId === 'string' ? data.channelId : null;
      decoded.push(...messages.map((message) => ({ ...pick(message), channel })));
    }

    return { success: true, messages: decoded };
  } catch (error) {
    return undecodable(error, 'Webhook request');
  }
}

function pick(message: InboundMessage) {
  return { id: message.id, name: message.name, data: message.data as unknown };
}

/**
 * Settles a delivery by its worst message: one that may succeed later is requeued (the
 * messages already applied are skipped as stale when it returns), one that can never apply
 * goes to the Ably dead letter queue, and the rest are acknowledged.
 */
export function settlementFor(settlements: Settlement[]): Settlement {
  return settlements.reduce<Settlement>(
    (worst, next) => (SETTLEMENT_RANK[next] > SETTLEMENT_RANK[worst] ? next : worst),
    'ack'
  );
}
