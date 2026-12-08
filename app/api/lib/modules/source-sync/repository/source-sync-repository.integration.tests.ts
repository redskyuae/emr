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
    await sourceSyncRepository.recordRemoval(tenantA, 'patient', stamp(3));
    await sourceSyncRepository.recordRemoval(tenantA, 'patient', stamp(2, HASH_2));
    await sourceSyncRepository.recordRemoval(tenantA, 'patient', stamp(3, HASH_1));

    expect(await sourceSyncRepository.findRemoval(tenantA, 'patient', 901)).toEqual({
      sourceVersion: 3,
      sourceHash: HASH_1,
    });

    await sourceSyncRepository.recordRemoval(tenantA, 'patient', stamp(3, HASH_2));
    expect(await sourceSyncRepository.findRemoval(tenantA, 'patient', 901)).toEqual({
      sourceVersion: 3,
      sourceHash: HASH_2,
    });

    await sourceSyncRepository.recordRemoval(tenantA, 'patient', stamp(5));
    expect(await sourceSyncRepository.findRemoval(tenantA, 'patient', 901)).toEqual({
      sourceVersion: 5,
      sourceHash: HASH_1,
    });
  });
});
