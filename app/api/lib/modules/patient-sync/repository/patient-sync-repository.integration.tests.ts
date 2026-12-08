import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { db } from '@/app/db';
import { organization } from '@/app/db/schema/auth';
import { country as countryTable } from '@/app/db/schema/country';
import { language as languageTable } from '@/app/db/schema/language';
import { nationality as nationalityTable } from '@/app/db/schema/nationality';
import { patient as patientTable } from '@/app/db/schema/patient';
import { religion as religionTable } from '@/app/db/schema/religion';
import { state as stateTable } from '@/app/db/schema/state';
import { getDatabaseError } from '@/app/api/lib/utils/db-errors';
import type { SourceStamp } from '../../source-sync/schemas/source-sync-schema';
import type { SyncedPatientValues } from '../schemas/patient-sync-schema';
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
