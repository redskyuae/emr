import { timingSafeEqual } from 'node:crypto';

import { StatusCodes } from 'http-status-codes';
import { NextResponse } from 'next/server';
import type { SourceSyncDrainResponse } from './types';

import { drainSourceSyncQueueCommand } from '@/app/api/lib/modules/source-sync/commands/drain-source-sync-queue-command';
import {
  readSourceSyncQueueSettings,
  type SourceSyncQueueSettings,
} from '@/app/api/lib/modules/source-sync/queue/source-sync-queue-settings';
import { describeError } from '@/app/api/lib/modules/source-sync/queue/source-sync-record-handler';

// Vercel stops the function after this many seconds (the Hobby plan's limit).
export const maxDuration = 60;

// The drain stops taking new deliveries after this long, leaving room to finish the one in hand.
const DRAIN_BUDGET_MS = 40_000;

function log(record: Record<string, unknown>) {
  const line = JSON.stringify({
    at: new Date().toISOString(),
    worker: 'source-sync-drain',
    ...record,
  });
  if (record.level === 'error') console.error(line);
  else console.log(line);
}

function failure(status: number, message: string) {
  return NextResponse.json({ message, errors: [message] }, { status });
}

/** Whether the request carries `Authorization: Bearer <CRON_SECRET>`, compared in constant time. */
function isAuthorized(header: string | null, secret: string) {
  const given = Buffer.from(header ?? '');
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Applies the Patient and Visit changes waiting in the Source Sync queue. Called every minute by
 * a scheduler with the CRON_SECRET (Vercel Cron sends it the same way), not by users.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();

  if (!secret) {
    return failure(StatusCodes.SERVICE_UNAVAILABLE, 'Source Sync drain is not configured.');
  }

  if (!isAuthorized(request.headers.get('authorization'), secret)) {
    return failure(StatusCodes.UNAUTHORIZED, 'Unauthorized');
  }

  let settings: SourceSyncQueueSettings;

  try {
    settings = readSourceSyncQueueSettings();
  } catch (error) {
    // The message names the missing or malformed setting, never its value.
    return failure(StatusCodes.SERVICE_UNAVAILABLE, (error as Error).message);
  }

  try {
    const result = await drainSourceSyncQueueCommand(settings, {
      deadline: Date.now() + DRAIN_BUDGET_MS,
      log,
    });

    if (!result.success) {
      return failure(result.status ?? StatusCodes.BAD_REQUEST, result.errors[0]);
    }

    log({ level: 'info', event: 'drained', ...result.data });
    return NextResponse.json<SourceSyncDrainResponse>({ data: result.data });
  } catch (error) {
    // Ably or the database could not be reached; the queue keeps every change for the next run.
    log({ level: 'error', event: 'drain', error: describeError(error) });
    return failure(StatusCodes.BAD_GATEWAY, 'Source Sync drain failed. It will run again.');
  }
}
