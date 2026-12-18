import { z } from 'zod';

/** Whether text can be stored: PostgreSQL text and JSONB refuse the NUL character (U+0000). */
export function hasNoNul(value: string | null | undefined) {
  return !value?.includes('\u0000');
}

/**
 * Whether text is well-formed UTF-16: a lone surrogate (half of a character, such as \ud800)
 * cannot be encoded as UTF-8, and PostgreSQL refuses it in JSONB, so a parked record holding one
 * would fail to park on every delivery.
 */
export function isWellFormedText(value: string | null | undefined) {
  return value?.isWellFormed() ?? true;
}

/**
 * Optional Source System text: trimmed, with blank or missing values read as null. Text with a
 * NUL character or a lone surrogate is refused here, so it fails validation instead of every
 * write retrying it.
 */
export function optionalText(field: string) {
  return z
    .string({ error: `${field} must be text.` })
    .refine(hasNoNul, `${field} must not contain a NUL character.`)
    .refine(isWellFormedText, `${field} must not contain a broken character.`)
    .nullable()
    .optional()
    .transform((value) => {
      const trimmed = value?.trim();
      return trimmed ? trimmed : null;
    });
}

export function flag(field: string) {
  return z.boolean({ error: `${field} must be true or false.` });
}

// Source ids and versions are stored in PostgreSQL integer columns.
const MAX_SOURCE_INTEGER = 2_147_483_647;

export function sourceIdentifier(field: string) {
  return z
    .number({ error: `${field} must be a positive integer.` })
    .int(`${field} must be a positive integer.`)
    .positive(`${field} must be a positive integer.`)
    .max(MAX_SOURCE_INTEGER, `${field} must be at most ${MAX_SOURCE_INTEGER}.`);
}

// The Source System sends local Tenant wall-clock times with no offset, e.g. 2026-12-08T09:30:00.
// A fractional-seconds suffix is tolerated because .NET serializers emit one when it is non-zero.
const SOURCE_DATE_TIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,7})?$/;

/**
 * The UTC instant of a calendar date and time. Unlike Date.UTC, it keeps a year below 100 as
 * written instead of reading it as 19xx.
 */
export function utcDate(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
  millisecond = 0
) {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, millisecond);

  return date;
}

function isCalendarDateTime(value: string) {
  const match = SOURCE_DATE_TIME_PATTERN.exec(value);

  if (!match) {
    return false;
  }

  const [year, month, day, hour, minute, second] = match.slice(1).map(Number);
  const date = utcDate(year, month, day, hour, minute, second);

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day &&
    date.getUTCHours() === hour &&
    date.getUTCMinutes() === minute &&
    date.getUTCSeconds() === second
  );
}

export function sourceDateTime(field: string) {
  return z
    .string({ error: `${field} must be a yyyy-MM-ddTHH:mm:ss date and time.` })
    .refine(isCalendarDateTime, `${field} must be a yyyy-MM-ddTHH:mm:ss date and time.`)
    .nullable()
    .optional()
    .transform((value) => value ?? null);
}

const recordFields = {
  sourceId: sourceIdentifier('sourceId'),
  sourceVersion: z
    .number({ error: 'sourceVersion must be a non-negative integer.' })
    .int('sourceVersion must be a non-negative integer.')
    .nonnegative('sourceVersion must be a non-negative integer.')
    .max(MAX_SOURCE_INTEGER, `sourceVersion must be at most ${MAX_SOURCE_INTEGER}.`),
  hash: z
    .string({ error: 'hash must be 64 hexadecimal characters.' })
    .regex(/^[0-9a-fA-F]{64}$/, 'hash must be 64 hexadecimal characters.')
    .transform((value) => value.toLowerCase()),
};

const SOURCE_OPERATIONS: readonly unknown[] = ['upsert', 'removed', 'merged'];

/** Whether a value is one of the operations sourceRecordSchema accepts, for Patients and Visits alike. */
export function isSourceOperation(value: unknown): value is 'upsert' | 'removed' | 'merged' {
  return SOURCE_OPERATIONS.includes(value);
}

/**
 * One Source System change to one record: an upsert carrying the record as `data`, or a
 * removal, or a merge into another record of the same kind.
 */
export function sourceRecordSchema<T extends z.ZodTypeAny>(data: T) {
  return z.discriminatedUnion(
    'operation',
    [
      z.object({ ...recordFields, operation: z.literal('upsert'), data }),
      z.object({ ...recordFields, operation: z.literal('removed') }),
      z.object({
        ...recordFields,
        operation: z.literal('merged'),
        mergedIntoSourceId: sourceIdentifier('mergedIntoSourceId'),
      }),
    ],
    { error: 'operation must be upsert, removed or merged.' }
  );
}

/** Where a Source System change lands: one Tenant, whose Tenant Time Zone reads its times. */
export type SourceSyncContext = {
  tenantId: string;
  timeZone: string;
};

/** The Source System identity and change counter a synced row stores. */
export type SourceStamp = {
  sourceId: number;
  sourceVersion: number;
  sourceHash: string;
};

/**
 * Whether a recorded removal holds an upsert back. Only a strictly newer version brings the
 * record back: a removed record has no content for a same-version correction to correct.
 */
export function isBlockedByRemoval(removal: { sourceVersion: number }, stamp: SourceStamp) {
  return stamp.sourceVersion <= removal.sourceVersion;
}

/** The kinds of Source System record that sync, as `source_sync_removal` names them. */
export type SourceRecordType =
  'patient' | 'visit' | 'treatment' | 'treatment-session' | 'consultation';

/**
 * Whether a change is no newer than what the EMR already holds: a lower sourceVersion, or the
 * same version with the same content. A same-version change with a different hash corrects a
 * live row and lands, but a deleted row comes back only with a strictly higher version, so a
 * correction to the version a removal carried cannot undo that removal.
 */
export function isStaleChange(
  stored: { sourceVersion: number | null; sourceHash: string | null; isDeleted: boolean },
  stamp: SourceStamp
) {
  if (stored.sourceVersion === null) {
    return false;
  }

  if (stamp.sourceVersion !== stored.sourceVersion) {
    return stamp.sourceVersion < stored.sourceVersion;
  }

  return stored.isDeleted || stamp.sourceHash === stored.sourceHash;
}

const SOURCE_SYNC_TYPES = [
  'patients',
  'visits',
  'treatments',
  'treatment-sessions',
  'consultations',
] as const;

const batchSchema = z.object(
  {
    batchId: z.string({ error: 'batchId must be text.' }).trim().min(1, 'batchId is required.'),
    mode: z.string({ error: 'mode must be text.' }).trim(),
    dryRun: flag('dryRun'),
    records: z.array(z.unknown(), { error: 'records must be a list.' }),
  },
  { error: 'body must be a Source Sync batch object.' }
);

/**
 * The Source System publishes one Ably message per batch: a wrapper naming the record type,
 * whose `body` is the batch as a JSON string. Each record in it is validated on its own later,
 * so one bad record does not reject the rest of the batch.
 */
export const sourceSyncBatchSchema = z
  .object(
    {
      type: z.enum(SOURCE_SYNC_TYPES, {
        error: 'type must be patients, visits, treatments, treatment-sessions or consultations.',
      }),
      client: optionalText('client'),
      body: z.string({ error: 'body must be a JSON string.' }),
    },
    { error: 'The message must be a Source Sync batch.' }
  )
  .transform((wrapper, context) => {
    let body: unknown;

    try {
      body = JSON.parse(wrapper.body);
    } catch {
      context.addIssue({ code: 'custom', message: 'body is not valid JSON.' });
      return z.NEVER;
    }

    const batch = batchSchema.safeParse(body);

    if (!batch.success) {
      for (const issue of batch.error.issues) {
        context.addIssue({ code: 'custom', message: issue.message });
      }
      return z.NEVER;
    }

    return { type: wrapper.type, client: wrapper.client, ...batch.data };
  });

export type SourceSyncBatch = z.infer<typeof sourceSyncBatchSchema>;
