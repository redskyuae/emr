import { StatusCodes } from 'http-status-codes';
import { NextResponse } from 'next/server';
import type { SettleAppointmentsResponse } from './types';

import { settleAppointmentsCommand } from '@/app/api/lib/modules/appointment/commands/settle-appointments-command';
import { isCronAuthorized } from '@/app/api/lib/utils/cron-auth';
import { describeError } from '@/app/api/lib/utils/db-errors';

// Vercel stops the function after this many seconds (the Hobby plan's limit).
export const maxDuration = 60;

function log(record: Record<string, unknown>) {
  const line = JSON.stringify({
    at: new Date().toISOString(),
    worker: 'appointment-settle',
    ...record,
  });
  if (record.level === 'error') console.error(line);
  else console.log(line);
}

function failure(status: number, message: string) {
  return NextResponse.json({ message, errors: [message] }, { status });
}

/**
 * Catches Procedure Appointments up with their Sessions and marks missed Appointments No Show.
 * Called once a day by a scheduler with the CRON_SECRET (Vercel Cron sends it), not by users.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();

  if (!secret) {
    return failure(StatusCodes.SERVICE_UNAVAILABLE, 'Settling Appointments is not configured.');
  }

  if (!isCronAuthorized(request.headers.get('authorization'), secret)) {
    return failure(StatusCodes.UNAUTHORIZED, 'Unauthorized');
  }

  try {
    const result = await settleAppointmentsCommand(
      { now: new Date() },
      { logError: (record) => log({ level: 'error', event: 'tenant', ...record }) }
    );

    if (!result.success) {
      return failure(result.status ?? StatusCodes.BAD_REQUEST, result.errors[0]);
    }

    log({ level: 'info', event: 'settled', ...result.data });
    return NextResponse.json<SettleAppointmentsResponse>({ data: result.data });
  } catch (error) {
    log({ level: 'error', event: 'settle', error: describeError(error) });
    return failure(
      StatusCodes.INTERNAL_SERVER_ERROR,
      'Settling Appointments failed. It will run again.'
    );
  }
}
