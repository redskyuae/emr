import { StatusCodes } from 'http-status-codes';

import { applyVisitSyncCommand } from '../../app/api/lib/modules/visit-sync/commands/apply-visit-sync-command';
import type { VisitSyncContext } from '../../app/api/lib/modules/visit-sync/schemas/visit-sync-schema';

// Conflicts from allocating a Visit Number or Queue Token, or from two workers creating the
// same Source Visit at once, clear on a second attempt; the rest are permanent.
const MAX_ATTEMPTS = 3;

/** The parts of an Ably message the handler reads. */
type IncomingMessage = {
  id?: string;
  name?: string;
  data?: unknown;
};

/**
 * One line per message, safe to log: it names the Source Visit and the outcome, never the
 * Patient's MRN or any other Visit content. `retryable` marks a failure that may clear on its
 * own (the database was unreachable, or conflicts outlasted every attempt), as opposed to one
 * the Source System has to fix (invalid content, an unknown Patient or Doctor).
 */
type VisitSyncLogRecord = {
  level: 'info' | 'error';
  retryable: boolean;
  ablyMessageId: string | null;
  sourceId: number | null;
  sourceVersion: number | null;
  operation: string | null;
  outcome: 'created' | 'updated' | 'removed' | 'skipped' | 'failed';
  visitId: number | null;
  errors: string[];
};

function decode(data: unknown): unknown {
  if (typeof data !== 'string') {
    return data;
  }

  try {
    return JSON.parse(data) as unknown;
  } catch {
    return data;
  }
}

function envelopeField<T>(payload: unknown, field: string, guard: (value: unknown) => value is T) {
  if (payload === null || typeof payload !== 'object') {
    return null;
  }

  const value = (payload as Record<string, unknown>)[field];
  return guard(value) ? value : null;
}

const isNumber = (value: unknown): value is number => typeof value === 'number';
const isString = (value: unknown): value is string => typeof value === 'string';

export async function handleVisitSyncMessage(
  message: IncomingMessage,
  context: VisitSyncContext
): Promise<VisitSyncLogRecord> {
  const payload = decode(message.data);
  const base = {
    ablyMessageId: message.id ?? null,
    sourceId: envelopeField(payload, 'sourceId', isNumber),
    sourceVersion: envelopeField(payload, 'sourceVersion', isNumber),
    operation: envelopeField(payload, 'operation', isString),
  };

  for (let attempt = 1; ; attempt += 1) {
    try {
      const result = await applyVisitSyncCommand(payload, context);

      if (result.success) {
        return {
          ...base,
          level: 'info',
          retryable: false,
          errors: [],
          outcome: result.data.outcome,
          visitId: result.data.visitId,
        };
      }

      const conflict = result.status === StatusCodes.CONFLICT;

      if (!conflict || attempt >= MAX_ATTEMPTS) {
        return {
          ...base,
          level: 'error',
          outcome: 'failed',
          retryable: conflict,
          visitId: null,
          errors: result.errors,
        };
      }
    } catch (error) {
      return {
        ...base,
        level: 'error',
        outcome: 'failed',
        retryable: true,
        visitId: null,
        errors: [error instanceof Error ? error.message : String(error)],
      };
    }
  }
}
