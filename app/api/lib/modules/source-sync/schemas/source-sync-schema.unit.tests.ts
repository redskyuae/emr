import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  isBlockedByRemoval,
  isStaleChange,
  sourceRecordSchema,
  sourceSyncBatchSchema,
} from './source-sync-schema';

const HASH = 'A'.repeat(64);

function wrapper(body: unknown, overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    client: ' AyurvedicTest ',
    type: 'patients',
    sentAt: '2026-12-08T06:30:29.2687342Z',
    signature: '',
    body: typeof body === 'string' ? body : JSON.stringify(body),
    ...overrides,
  };
}

const batch = {
  schemaVersion: 1,
  batchId: 'b-1',
  sourceEpoch: '0d889dbd-da3c-4ab7-846f-de5691413ce7',
  mode: 'backfill',
  dryRun: false,
  records: [{ sourceId: 1 }, { sourceId: 2 }],
};

const errorsOf = (value: unknown) => {
  const result = sourceSyncBatchSchema.safeParse(value);
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
};

describe('sourceSyncBatchSchema', () => {
  it('should unwrap the JSON body into the batch, keeping records unvalidated', () => {
    expect(sourceSyncBatchSchema.parse(wrapper(batch))).toEqual({
      type: 'patients',
      client: 'AyurvedicTest',
      batchId: 'b-1',
      mode: 'backfill',
      dryRun: false,
      records: [{ sourceId: 1 }, { sourceId: 2 }],
    });
  });

  it.each(['treatments', 'treatment-sessions', 'consultations'])(
    'should accept a %s batch',
    (type) => {
      expect(sourceSyncBatchSchema.parse(wrapper(batch, { type }))).toMatchObject({ type });
    }
  );

  it('should reject a type that is not a Source Sync batch type', () => {
    expect(errorsOf(wrapper(batch, { type: 'appointments' }))).toEqual([
      'type must be patients, visits, treatments, treatment-sessions or consultations.',
    ]);
  });

  it('should reject a body that is not JSON', () => {
    expect(errorsOf(wrapper('{not json'))).toEqual(['body is not valid JSON.']);
  });

  it('should reject a body that is not a batch', () => {
    expect(errorsOf(wrapper({ ...batch, records: 'none', dryRun: 'no' }))).toEqual([
      'dryRun must be true or false.',
      'records must be a list.',
    ]);
  });

  it('should require a batchId', () => {
    expect(errorsOf(wrapper({ ...batch, batchId: '   ' }))).toEqual(['batchId is required.']);
  });

  it('should require the batchId to be text', () => {
    expect(errorsOf(wrapper({ ...batch, batchId: undefined }))).toEqual(['batchId must be text.']);
  });

  it('should reject a message that is not a wrapper object', () => {
    expect(errorsOf('patients')).toEqual(['The message must be a Source Sync batch.']);
  });
});

describe('sourceRecordSchema', () => {
  const schema = sourceRecordSchema(z.object({ name: z.string() }));

  it('should parse an upsert and lower-case its hash', () => {
    expect(
      schema.parse({
        sourceId: 7,
        sourceVersion: 0,
        hash: HASH,
        operation: 'upsert',
        mergedIntoSourceId: null,
        data: { name: 'x' },
      })
    ).toEqual({
      sourceId: 7,
      sourceVersion: 0,
      hash: 'a'.repeat(64),
      operation: 'upsert',
      data: { name: 'x' },
    });
  });

  it('should require mergedIntoSourceId on a merge', () => {
    const result = schema.safeParse({
      sourceId: 7,
      sourceVersion: 1,
      hash: HASH,
      operation: 'merged',
    });

    expect(result.success).toBe(false);
  });

  const record = (overrides: Record<string, unknown>) => ({
    sourceId: 7,
    sourceVersion: 1,
    hash: HASH,
    operation: 'removed',
    ...overrides,
  });
  const recordErrors = (value: unknown) => {
    const result = schema.safeParse(value);
    return result.success ? [] : result.error.issues.map((issue) => issue.message);
  };

  it('should accept ids and versions up to the PostgreSQL integer maximum', () => {
    expect(recordErrors(record({ sourceId: 2147483647, sourceVersion: 2147483647 }))).toEqual([]);
  });

  it('should reject ids and versions past the PostgreSQL integer maximum', () => {
    expect(recordErrors(record({ sourceId: 2147483648, sourceVersion: 2147483648 }))).toEqual([
      'sourceId must be at most 2147483647.',
      'sourceVersion must be at most 2147483647.',
    ]);
  });

  it('should reject an unknown operation', () => {
    const result = schema.safeParse({ sourceId: 7, sourceVersion: 1, hash: HASH, operation: 'x' });

    expect(result.success ? [] : result.error.issues.map((issue) => issue.message)).toEqual([
      'operation must be upsert, removed or merged.',
    ]);
  });
});

describe('isStaleChange', () => {
  const stamp = { sourceId: 7, sourceVersion: 3, sourceHash: 'a'.repeat(64) };
  const stored = (sourceVersion: number, hash: string, isDeleted = false) => ({
    isDeleted,
    sourceVersion,
    sourceHash: hash.repeat(64),
  });

  it('should treat a lower version, or the same version and content, as stale', () => {
    expect(isStaleChange(stored(4, 'b'), stamp)).toBe(true);
    expect(isStaleChange(stored(3, 'a'), stamp)).toBe(true);
  });

  it('should let a higher version, a same-version correction or an unstamped row through', () => {
    expect(isStaleChange(stored(2, 'a'), stamp)).toBe(false);
    expect(isStaleChange(stored(3, 'b'), stamp)).toBe(false);
    expect(isStaleChange({ sourceVersion: null, sourceHash: null, isDeleted: false }, stamp)).toBe(
      false
    );
  });

  it('should bring a deleted row back only with a strictly higher version', () => {
    expect(isStaleChange(stored(3, 'b', true), stamp)).toBe(true);
    expect(isStaleChange(stored(3, 'a', true), stamp)).toBe(true);
    expect(isStaleChange(stored(2, 'b', true), stamp)).toBe(false);
  });
});

describe('isBlockedByRemoval', () => {
  const stamp = { sourceId: 7, sourceVersion: 3, sourceHash: 'a'.repeat(64) };

  it('should hold back any upsert that is not strictly newer than the removal', () => {
    expect(isBlockedByRemoval({ sourceVersion: 4 }, stamp)).toBe(true);
    expect(isBlockedByRemoval({ sourceVersion: 3 }, stamp)).toBe(true);
  });

  it('should let a strictly newer upsert through', () => {
    expect(isBlockedByRemoval({ sourceVersion: 2 }, stamp)).toBe(false);
  });
});
