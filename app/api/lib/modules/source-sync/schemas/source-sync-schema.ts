import { z } from 'zod';

/** Optional Source System text: trimmed, with blank or missing values read as null. */
export function optionalText(field: string) {
  return z
    .string({ error: `${field} must be text.` })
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

export function sourceIdentifier(field: string) {
  return z
    .number({ error: `${field} must be a positive integer.` })
    .int(`${field} must be a positive integer.`)
    .positive(`${field} must be a positive integer.`);
}

const recordFields = {
  sourceId: sourceIdentifier('sourceId'),
  sourceVersion: z
    .number({ error: 'sourceVersion must be a non-negative integer.' })
    .int('sourceVersion must be a non-negative integer.')
    .nonnegative('sourceVersion must be a non-negative integer.'),
  hash: z
    .string({ error: 'hash must be 64 hexadecimal characters.' })
    .regex(/^[0-9a-fA-F]{64}$/, 'hash must be 64 hexadecimal characters.')
    .transform((value) => value.toLowerCase()),
};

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

const SOURCE_SYNC_TYPES = ['patients', 'visits'] as const;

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
      type: z.enum(SOURCE_SYNC_TYPES, { error: 'type must be patients or visits.' }),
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
