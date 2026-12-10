import { describe, expect, it } from 'vitest';

import type { SourceStamp } from '../schemas/source-sync-schema';
import { sourceSyncRepository } from './source-sync-repository';

const tenantA = 'tenant-a-test';
const tenantB = 'tenant-b-test';
const HASH_1 = '1'.repeat(64);
const HASH_2 = '2'.repeat(64);

function stamp(sourceVersion: number, sourceHash = HASH_1, sourceId = 901): SourceStamp {
  return { sourceId, sourceVersion, sourceHash };
}

describe('sourceSyncRepository removals', () => {
  it('should find nothing for a Source record never removed', async () => {
    expect(await sourceSyncRepository.findRemoval(tenantA, 'visit', 901)).toBeUndefined();
  });

  it('should record a removal by Tenant, record type and source id', async () => {
    await sourceSyncRepository.recordRemoval(tenantA, 'visit', stamp(3));

    expect(await sourceSyncRepository.findRemoval(tenantA, 'visit', 901)).toEqual({
      sourceVersion: 3,
      sourceHash: HASH_1,
    });
    expect(await sourceSyncRepository.findRemoval(tenantA, 'patient', 901)).toBeUndefined();
    expect(await sourceSyncRepository.findRemoval(tenantB, 'visit', 901)).toBeUndefined();
  });

  it('should keep the newest removal of a Source record', async () => {
    const stored = { sourceVersion: 3, sourceHash: HASH_1 };
    expect(await sourceSyncRepository.recordRemoval(tenantA, 'patient', stamp(3))).toBe(true);

    expect(await sourceSyncRepository.recordRemoval(tenantA, 'patient', stamp(2, HASH_2))).toBe(
      false
    );
    expect(await sourceSyncRepository.findRemoval(tenantA, 'patient', 901)).toEqual(stored);

    expect(await sourceSyncRepository.recordRemoval(tenantA, 'patient', stamp(3, HASH_1))).toBe(
      false
    );
    expect(await sourceSyncRepository.findRemoval(tenantA, 'patient', 901)).toEqual(stored);

    expect(await sourceSyncRepository.recordRemoval(tenantA, 'patient', stamp(3, HASH_2))).toBe(
      true
    );
    expect(await sourceSyncRepository.findRemoval(tenantA, 'patient', 901)).toEqual({
      sourceVersion: 3,
      sourceHash: HASH_2,
    });

    expect(await sourceSyncRepository.recordRemoval(tenantA, 'patient', stamp(5))).toBe(true);
    expect(await sourceSyncRepository.findRemoval(tenantA, 'patient', 901)).toEqual({
      sourceVersion: 5,
      sourceHash: HASH_1,
    });
  });
});

describe('sourceSyncRepository drain lock', () => {
  it('should let only one drain of a Tenant run at a time', async () => {
    let finishFirst: () => void = () => undefined;
    const first = sourceSyncRepository.runDrainExclusively(
      tenantA,
      () => new Promise<string>((resolve) => (finishFirst = () => resolve('first')))
    );
    // Give the first drain time to take the lock.
    await new Promise((resolve) => setTimeout(resolve, 500));

    expect(await sourceSyncRepository.runDrainExclusively(tenantA, async () => 'second')).toEqual({
      ran: false,
    });
    expect(await sourceSyncRepository.runDrainExclusively(tenantB, async () => 'other')).toEqual({
      ran: true,
      result: 'other',
    });

    finishFirst();
    expect(await first).toEqual({ ran: true, result: 'first' });
    expect(await sourceSyncRepository.runDrainExclusively(tenantA, async () => 'later')).toEqual({
      ran: true,
      result: 'later',
    });
  });
});
