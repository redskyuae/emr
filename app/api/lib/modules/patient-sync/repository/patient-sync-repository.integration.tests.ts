import { eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { db } from '@/app/db';
import { organization } from '@/app/db/schema/auth';
import { country as countryTable } from '@/app/db/schema/country';
import { language as languageTable } from '@/app/db/schema/language';
import { nationality as nationalityTable } from '@/app/db/schema/nationality';
import {
  patient as patientTable,
  patientMrnCounter as patientMrnCounterTable,
} from '@/app/db/schema/patient';
import { religion as religionTable } from '@/app/db/schema/religion';
import { state as stateTable } from '@/app/db/schema/state';
import { getDatabaseError } from '@/app/api/lib/utils/db-errors';
import type { SourceStamp } from '../../source-sync/schemas/source-sync-schema';
import type { SyncedPatientValues } from '../schemas/patient-sync-schema';
import { allocatePatientMrn } from '../../patient/repository/patient-mrn';
import { patientRepository } from '../../patient/repository/patient-repository';
import { patientSyncRepository } from './patient-sync-repository';

const tenantA = 'tenant-a-test';
const tenantB = 'tenant-b-test';
const HASH_1 = '1'.repeat(64);
const HASH_2 = '2'.repeat(64);

async function createTenant(tenantId: string) {
  await db
    .insert(organization)
    .values({ id: tenantId, name: tenantId, slug: tenantId, createdAt: new Date() })
    .onConflictDoNothing();
}

function stamp(sourceVersion: number, sourceHash = HASH_1, sourceId = 4512): SourceStamp {
  return { sourceId, sourceVersion, sourceHash };
}

function values(overrides: Partial<SyncedPatientValues> = {}): SyncedPatientValues {
  return {
    mrn: 'MF1234',
    uid: null,
    city: 'Abu Dhabi',
    email: null,
    phone: '0501234567',
    title: 'mrs',
    isVip: false,
    gender: 'female',
    stateId: null,
    isActive: true,
    lastName: 'Rao',
    countryId: null,
    firstName: 'Asha',
    languageId: null,
    middleName: null,
    religionId: null,
    emiratesId: null,
    dateOfBirth: '1988-04-12',
    addressLine1: 'Villa 7',
    maritalStatus: 'married',
    nationalityId: null,
    passportNumber: null,
    registrationStatus: 'registered',
    ...overrides,
  };
}

async function readPatient(id: number) {
  const [row] = await db.select().from(patientTable).where(eq(patientTable.id, id));
  return row;
}

async function createEmrPatient(tenantId: string, mrn: string, isDeleted = false) {
  const [row] = await db
    .insert(patientTable)
    .values({ tenantId, mrn, isDeleted, firstName: 'Ravi', lastName: 'Nair', phone: '0507654321' })
    .returning({ id: patientTable.id });

  return row.id;
}

beforeEach(async () => {
  await createTenant(tenantA);
  await createTenant(tenantB);
});

describe('patientSyncRepository lookups', () => {
  it('should find a synced Patient by source id within the Tenant, deleted ones included', async () => {
    const id = await patientSyncRepository.createSyncedPatient(tenantA, stamp(1), values());
    await patientSyncRepository.removeSyncedPatient(tenantA, id, stamp(2));

    expect(await patientSyncRepository.findPatientBySourceId(tenantA, 4512)).toEqual({
      id,
      mrn: 'MF1234',
      isActive: true,
      isDeleted: true,
      sourceId: 4512,
      sourceVersion: 2,
      sourceHash: HASH_1,
    });
    expect(await patientSyncRepository.findPatientBySourceId(tenantB, 4512)).toBeUndefined();
  });

  it('should find the Patient holding an MRN case-insensitively, deleted ones included', async () => {
    const id = await createEmrPatient(tenantA, 'MF9001', true);

    expect(await patientSyncRepository.findPatientByMrn(tenantA, 'mf9001')).toMatchObject({
      id,
      sourceId: null,
      isDeleted: true,
    });
    expect(await patientSyncRepository.findPatientByMrn(tenantB, 'MF9001')).toBeUndefined();
  });

  it('should match reference data by name or code, preferring the earlier key', async () => {
    const [islam] = await db
      .insert(religionTable)
      .values({ name: 'Islam', code: 'ISL' })
      .returning({ id: religionTable.id });
    const [hindi] = await db
      .insert(languageTable)
      .values({ name: 'Hindi', code: 'HIN' })
      .returning({ id: languageTable.id });
    const [indian] = await db
      .insert(nationalityTable)
      .values({ name: 'Indian', code: 'IND' })
      .returning({ id: nationalityTable.id });
    await db.insert(nationalityTable).values({ name: 'Old Indian', code: 'OIN', isDeleted: true });

    expect(await patientSyncRepository.findReligionId(['muslim', 'islam'])).toBe(islam.id);
    expect(await patientSyncRepository.findLanguageId(['hin'])).toBe(hindi.id);
    expect(await patientSyncRepository.findNationalityId(['indian'])).toBe(indian.id);
    expect(await patientSyncRepository.findNationalityId(['old indian'])).toBeUndefined();
    expect(await patientSyncRepository.findNationalityId([])).toBeUndefined();
  });

  it('should find an emirate by name within its country when the country is known', async () => {
    const [uae] = await db
      .insert(countryTable)
      .values({ name: 'United Arab Emirates', code: 'AE' })
      .returning({ id: countryTable.id });
    const [other] = await db
      .insert(countryTable)
      .values({ name: 'India', code: 'IN' })
      .returning({ id: countryTable.id });
    const [abuDhabi] = await db
      .insert(stateTable)
      .values({ name: 'Abu Dhabi', countryId: uae.id })
      .returning({ id: stateTable.id });

    expect(await patientSyncRepository.findCountryId(['ae'])).toBe(uae.id);
    expect(await patientSyncRepository.findStateId('abu dhabi', null)).toEqual({
      id: abuDhabi.id,
      countryId: uae.id,
    });
    expect(await patientSyncRepository.findStateId('Abu Dhabi', other.id)).toBeUndefined();
  });

  it('should match no state by a name that several countries share unless the country is known', async () => {
    const [kenya] = await db
      .insert(countryTable)
      .values({ name: 'Kenya', code: 'KE' })
      .returning({ id: countryTable.id });
    const [ghana] = await db
      .insert(countryTable)
      .values({ name: 'Ghana', code: 'GH' })
      .returning({ id: countryTable.id });
    const [centralKenya] = await db
      .insert(stateTable)
      .values({ name: 'Central', countryId: kenya.id })
      .returning({ id: stateTable.id });
    await db.insert(stateTable).values({ name: 'Central', countryId: ghana.id });

    expect(await patientSyncRepository.findStateId('Central', null)).toBeUndefined();
    expect(await patientSyncRepository.findStateId('Central', kenya.id)).toEqual({
      id: centralKenya.id,
      countryId: kenya.id,
    });
  });
});

function registration(tenantId: string) {
  return {
    tenantId,
    title: 'mr' as const,
    firstName: 'Ravi',
    lastName: 'Nair',
    gender: 'male' as const,
    dateOfBirth: '1985-02-01',
    phone: '0507654321',
  };
}

/** Waits until another session's query is blocked on a lock, so a race starts in a known order. */
async function waitForBlockedQuery() {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const result = await db.execute(
      sql`select 1 from pg_stat_activity
        where datname = current_database() and wait_event_type = 'Lock' and pid <> pg_backend_pid()`
    );

    if (result.rows.length > 0) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  throw new Error('No query became blocked on a lock.');
}

async function readMrnCounter(tenantId: string) {
  const [row] = await db
    .select({ lastNumber: patientMrnCounterTable.lastNumber })
    .from(patientMrnCounterTable)
    .where(eq(patientMrnCounterTable.tenantId, tenantId));
  return row?.lastNumber;
}

describe('patientSyncRepository activity stamps', () => {
  it('should stamp the deactivation of a Patient created inactive', async () => {
    const id = await patientSyncRepository.createSyncedPatient(
      tenantA,
      stamp(1),
      values({ isActive: false })
    );

    expect(await readPatient(id)).toMatchObject({ isActive: false, reactivatedAt: null });
    expect((await readPatient(id)).deactivatedAt).toBeInstanceOf(Date);
  });

  it('should stamp a change of isActive from the row being updated', async () => {
    const id = await patientSyncRepository.createSyncedPatient(tenantA, stamp(1), values());

    await patientSyncRepository.updateSyncedPatient(
      tenantA,
      id,
      stamp(2),
      values({ isActive: false })
    );
    const deactivated = await readPatient(id);
    expect(deactivated.deactivatedAt).toBeInstanceOf(Date);
    expect(deactivated.reactivatedAt).toBeNull();

    await patientSyncRepository.updateSyncedPatient(tenantA, id, stamp(3), values());
    const reactivated = await readPatient(id);
    expect(reactivated.reactivatedAt).toBeInstanceOf(Date);
    expect(reactivated.deactivatedAt).toEqual(deactivated.deactivatedAt);
  });

  it('should keep the stamps when isActive does not change', async () => {
    const id = await patientSyncRepository.createSyncedPatient(tenantA, stamp(1), values());

    await patientSyncRepository.updateSyncedPatient(tenantA, id, stamp(2), values());

    expect(await readPatient(id)).toMatchObject({ deactivatedAt: null, reactivatedAt: null });
  });

  it('should record a reactivation when an EMR user deactivated the Patient in between', async () => {
    const id = await patientSyncRepository.createSyncedPatient(tenantA, stamp(1), values());
    await db.update(patientTable).set({ isActive: false }).where(eq(patientTable.id, id));

    await patientSyncRepository.updateSyncedPatient(tenantA, id, stamp(2), values());

    expect(await readPatient(id)).toMatchObject({ isActive: true });
    expect((await readPatient(id)).reactivatedAt).toBeInstanceOf(Date);
  });
  it('should record a reactivation when an inactive Patient is removed and restored active', async () => {
    const id = await patientSyncRepository.createSyncedPatient(
      tenantA,
      stamp(1),
      values({ isActive: false })
    );
    await patientSyncRepository.removeSyncedPatient(tenantA, id, stamp(2));

    await patientSyncRepository.updateSyncedPatient(tenantA, id, stamp(3), values());

    expect(await readPatient(id)).toMatchObject({ isActive: true, isDeleted: false });
    expect((await readPatient(id)).reactivatedAt).toBeInstanceOf(Date);
  });

  it('should keep the deactivation stamp when an inactive Patient is restored inactive', async () => {
    const id = await patientSyncRepository.createSyncedPatient(
      tenantA,
      stamp(1),
      values({ isActive: false })
    );
    const { deactivatedAt } = await readPatient(id);
    await patientSyncRepository.removeSyncedPatient(tenantA, id, stamp(2));

    await patientSyncRepository.updateSyncedPatient(
      tenantA,
      id,
      stamp(3),
      values({ isActive: false })
    );

    expect(await readPatient(id)).toMatchObject({ deactivatedAt, reactivatedAt: null });
  });
});

describe('patientSyncRepository MRN counter', () => {
  it('should move the counter past a synced MRN in the generated form', async () => {
    await patientSyncRepository.createSyncedPatient(tenantA, stamp(1), values({ mrn: 'MRN-1500' }));
    expect(await readMrnCounter(tenantA)).toBe(1500);

    await patientSyncRepository.createSyncedPatient(
      tenantA,
      stamp(1, HASH_1, 4513),
      values({ mrn: 'mrn-1200' })
    );
    expect(await readMrnCounter(tenantA)).toBe(1500);
    expect(await readMrnCounter(tenantB)).toBeUndefined();
  });

  it('should keep registration starting at MRN-1001 after a lower synced MRN', async () => {
    await patientSyncRepository.createSyncedPatient(tenantA, stamp(1), values({ mrn: 'MRN-0005' }));

    expect(await readMrnCounter(tenantA)).toBe(1000);
  });

  it('should move the counter when an update changes the MRN', async () => {
    const id = await patientSyncRepository.createSyncedPatient(tenantA, stamp(1), values());
    expect(await readMrnCounter(tenantA)).toBeUndefined();

    await patientSyncRepository.updateSyncedPatient(
      tenantA,
      id,
      stamp(2),
      values({ mrn: 'MRN-2001' })
    );

    expect(await readMrnCounter(tenantA)).toBe(2001);
  });

  it('should let registration continue after the highest synced MRN it reserves', async () => {
    await patientSyncRepository.createSyncedPatient(
      tenantA,
      stamp(1),
      values({ mrn: 'MRN-999999999' })
    );

    const registered = await patientRepository.createPatient(registration(tenantA));

    expect(registered.mrn).toBe('MRN-1000000000');
  });

  it('should pass over a synced MRN beyond the reserved range when registering', async () => {
    await patientSyncRepository.createSyncedPatient(
      tenantA,
      stamp(1),
      values({ mrn: 'MRN-999999999' })
    );
    await patientSyncRepository.createSyncedPatient(
      tenantA,
      stamp(1, HASH_1, 4513),
      values({ mrn: 'MRN-1000000000' })
    );

    expect((await patientRepository.createPatient(registration(tenantA))).mrn).toBe(
      'MRN-1000000001'
    );
    expect((await patientRepository.createPatient(registration(tenantA))).mrn).toBe(
      'MRN-1000000002'
    );
  });

  it('should pass over an MRN a deleted Patient holds when registering', async () => {
    const id = await patientSyncRepository.createSyncedPatient(
      tenantA,
      stamp(1),
      values({ mrn: 'mrn-1001' })
    );
    await patientSyncRepository.removeSyncedPatient(tenantA, id, stamp(2));
    // Start the counter afresh, so registration's first pick is the MRN the deleted Patient holds.
    await db.delete(patientMrnCounterTable).where(eq(patientMrnCounterTable.tenantId, tenantA));

    expect((await patientRepository.createPatient(registration(tenantA))).mrn).toBe('MRN-1002');
  });

  it('should let a registration holding an MRN finish before a sync writing the same MRN', async () => {
    let synced: Promise<number> | undefined;

    await db.transaction(async (tx) => {
      const mrn = await allocatePatientMrn(tx, tenantA);
      expect(mrn).toBe('MRN-1001');

      // The sync waits for the registration rather than inserting the MRN first.
      synced = patientSyncRepository.createSyncedPatient(tenantA, stamp(1), values({ mrn }));
      synced.catch(() => undefined);
      await waitForBlockedQuery();

      await tx.insert(patientTable).values({ ...values({ mrn }), tenantId: tenantA });
    });

    const error = await synced?.then(
      () => undefined,
      (failure: unknown) => failure
    );
    expect(getDatabaseError(error)).toMatchObject({
      code: '23505',
      constraint: 'patient_tenant_mrn_idx',
    });
  });

  it('should refuse to register once the MRN counter reaches the integer limit', async () => {
    await db
      .insert(patientMrnCounterTable)
      .values({ tenantId: tenantA, lastNumber: 2_147_483_647 });

    await expect(patientRepository.createPatient(registration(tenantA))).rejects.toThrow(
      'The Tenant has no generated Patient MRN left to allocate.'
    );
    expect(await readMrnCounter(tenantA)).toBe(2_147_483_647);
  });

  it('should leave the counter alone for a synced MRN near the integer limit', async () => {
    await patientSyncRepository.createSyncedPatient(
      tenantA,
      stamp(1),
      values({ mrn: 'MRN-2147483647' })
    );
    expect(await readMrnCounter(tenantA)).toBeUndefined();

    const first = await patientRepository.createPatient(registration(tenantA));
    const second = await patientRepository.createPatient(registration(tenantA));

    expect([first.mrn, second.mrn]).toEqual(['MRN-1001', 'MRN-1002']);
  });

  it('should leave the counter alone for a stale update', async () => {
    const id = await patientSyncRepository.createSyncedPatient(tenantA, stamp(2), values());

    await patientSyncRepository.updateSyncedPatient(
      tenantA,
      id,
      stamp(1),
      values({ mrn: 'MRN-2001' })
    );

    expect(await readMrnCounter(tenantA)).toBeUndefined();
  });
});

describe('patientSyncRepository writes', () => {
  it('should create a Patient with its source stamp', async () => {
    const id = await patientSyncRepository.createSyncedPatient(tenantA, stamp(1), values());

    expect(await readPatient(id)).toMatchObject({
      tenantId: tenantA,
      mrn: 'MF1234',
      firstName: 'Asha',
      sourceId: 4512,
      sourceVersion: 1,
      sourceHash: HASH_1,
    });
  });

  it('should keep one Patient per Source Patient per Tenant, deleted rows included', async () => {
    const id = await patientSyncRepository.createSyncedPatient(tenantA, stamp(1), values());
    await patientSyncRepository.removeSyncedPatient(tenantA, id, stamp(2));

    const duplicate = await patientSyncRepository
      .createSyncedPatient(tenantA, stamp(3), values({ mrn: 'MF5555' }))
      .catch((error: unknown) => error);

    expect(getDatabaseError(duplicate)).toMatchObject({
      code: '23505',
      constraint: 'patient_tenant_source_idx',
    });
    await expect(
      patientSyncRepository.createSyncedPatient(tenantB, stamp(1), values())
    ).resolves.toBeTypeOf('number');
  });

  it('should update only with a newer version or a changed hash', async () => {
    const id = await patientSyncRepository.createSyncedPatient(tenantA, stamp(2), values());
    const changed = values({ firstName: 'Asha Mary' });

    expect(
      await patientSyncRepository.updateSyncedPatient(tenantA, id, stamp(1, HASH_2), changed)
    ).toBeUndefined();
    expect(
      await patientSyncRepository.updateSyncedPatient(tenantA, id, stamp(2, HASH_1), changed)
    ).toBeUndefined();
    expect((await readPatient(id)).firstName).toBe('Asha');

    expect(
      await patientSyncRepository.updateSyncedPatient(tenantA, id, stamp(2, HASH_2), changed)
    ).toBe(id);
    expect(await readPatient(id)).toMatchObject({ firstName: 'Asha Mary', sourceHash: HASH_2 });
  });

  it('should take over a Patient registered in the EMR, keeping columns sync does not own', async () => {
    const id = await createEmrPatient(tenantA, 'MF1234');
    await db.update(patientTable).set({ bloodGroup: 'O+' }).where(eq(patientTable.id, id));

    expect(await patientSyncRepository.updateSyncedPatient(tenantA, id, stamp(1), values())).toBe(
      id
    );
    expect(await readPatient(id)).toMatchObject({
      sourceId: 4512,
      firstName: 'Asha',
      bloodGroup: 'O+',
    });
  });

  it('should not update another Tenant’s Patient', async () => {
    const id = await patientSyncRepository.createSyncedPatient(tenantA, stamp(1), values());

    expect(
      await patientSyncRepository.updateSyncedPatient(tenantB, id, stamp(5), values())
    ).toBeUndefined();
  });

  it('should soft-delete on remove and restore on a newer upsert', async () => {
    const id = await patientSyncRepository.createSyncedPatient(tenantA, stamp(1), values());

    expect(await patientSyncRepository.removeSyncedPatient(tenantA, id, stamp(1))).toBe(false);
    expect(await patientSyncRepository.removeSyncedPatient(tenantA, id, stamp(2))).toBe(true);
    expect(await readPatient(id)).toMatchObject({ isDeleted: true, sourceVersion: 2 });
    expect((await readPatient(id)).deletedOn).toBeInstanceOf(Date);

    expect(
      await patientSyncRepository.updateSyncedPatient(tenantA, id, stamp(2, HASH_2), values())
    ).toBeUndefined();
    expect(await readPatient(id)).toMatchObject({ isDeleted: true, sourceVersion: 2 });

    await patientSyncRepository.updateSyncedPatient(tenantA, id, stamp(3), values());
    expect(await readPatient(id)).toMatchObject({ isDeleted: false, deletedOn: null });
  });

  it('should refuse a second active Patient with the same real Emirates ID', async () => {
    await patientSyncRepository.createSyncedPatient(
      tenantA,
      stamp(1),
      values({ emiratesId: '784198812345671' })
    );

    const duplicate = await patientSyncRepository
      .createSyncedPatient(
        tenantA,
        stamp(1, HASH_1, 4513),
        values({ mrn: 'MF5555', emiratesId: '784198812345671' })
      )
      .catch((error: unknown) => error);

    expect(getDatabaseError(duplicate)).toMatchObject({
      code: '23505',
      constraint: 'patient_tenant_emirates_id_idx',
    });
  });
});
