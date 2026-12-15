import { randomUUID } from 'node:crypto';

import { StatusCodes } from 'http-status-codes';
import { NextResponse } from 'next/server';

import { applySourceSyncWebhookCommand } from '@/app/api/lib/modules/source-sync/commands/apply-source-sync-webhook-command';
import { isSignedByAbly } from '@/app/api/lib/modules/source-sync/queue/ably-webhook-signature';
import {
  readSourceSyncWebhookSettings,
  type SourceSyncWebhookSettings,
} from '@/app/api/lib/modules/source-sync/queue/source-sync-queue-settings';
import { describeError } from '@/app/api/lib/utils/db-errors';
import type { SourceSyncWebhookResponse } from './types';

// Vercel stops the function after this many seconds (the Hobby plan's limit).
export const maxDuration = 60;

// A batch still being applied after this long stops before its next record, and Ably retries it.
const APPLY_BUDGET_MS = 45_000;

function log(record: Record<string, unknown>) {
  const line = JSON.stringify({
    at: new Date().toISOString(),
    worker: 'source-sync-webhook',
    ...record,
  });
  if (record.level === 'error') console.error(line);
  else console.log(line);
}

function failure(status: number, message: string) {
  return NextResponse.json({ message, errors: [message] }, { status });
}

/**
 * Applies the Source System changes an Ably webhook rule posts as soon as they are published.
 * Called by Ably, signed with ABLY_API_KEY, not by users. Ably retries a 5xx answer, so a change
 * that may apply later answers 503; one that never will answers 422.
 */
export async function POST(request: Request) {
  let settings: SourceSyncWebhookSettings;

  try {
    settings = readSourceSyncWebhookSettings();
  } catch (error) {
    // The message names the missing or malformed setting, never its value.
    return failure(StatusCodes.SERVICE_UNAVAILABLE, (error as Error).message);
  }

  const content = Buffer.from(await request.arrayBuffer());
  const signature = {
    key: request.headers.get('x-ably-key'),
    signature: request.headers.get('x-ably-signature'),
  };

  if (!isSignedByAbly(content, signature, settings.signingKey)) {
    return failure(StatusCodes.UNAUTHORIZED, 'Unauthorized');
  }

  if (request.headers.get('content-type')?.toLowerCase().includes('msgpack')) {
    return failure(
      StatusCodes.UNSUPPORTED_MEDIA_TYPE,
      'Send the webhook as JSON: MessagePack is not supported.'
    );
  }

  const webhookRequest = randomUUID();
  const headers = Object.fromEntries(request.headers.entries());
  log({ level: 'info', event: 'received', webhookRequest, bytes: content.length });

  try {
    const result = await applySourceSyncWebhookCommand(
      settings,
      { content, properties: { headers } },
      { log, webhookRequest, stopApplyingAt: Date.now() + APPLY_BUDGET_MS }
    );

    if (!result.success) {
      log({ level: 'error', event: 'webhook', webhookRequest, error: result.errors[0] });
      return failure(result.status ?? StatusCodes.BAD_REQUEST, result.errors[0]);
    }

    const { settlement } = result.data;
    log({
      level: settlement === 'ack' ? 'info' : 'error',
      event: 'webhook',
      webhookRequest,
      ...result.data,
    });

    if (settlement === 'requeue') {
      return failure(
        StatusCodes.SERVICE_UNAVAILABLE,
        'Some records could not be applied yet. Ably will retry.'
      );
    }

    if (settlement === 'dead-letter') {
      return failure(
        StatusCodes.UNPROCESSABLE_ENTITY,
        'Some records can never be applied. See the Source Sync logs.'
      );
    }

    return NextResponse.json<SourceSyncWebhookResponse>({ data: result.data });
  } catch (error) {
    // The database could not be reached; Ably retries, and the queue keeps every change too.
    log({ level: 'error', event: 'webhook', webhookRequest, error: describeError(error) });
    return failure(StatusCodes.BAD_GATEWAY, 'Source Sync webhook failed. Ably will retry.');
  }
}
