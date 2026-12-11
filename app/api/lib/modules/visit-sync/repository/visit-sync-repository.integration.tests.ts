import { randomUUID } from 'node:crypto';

import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { db } from '@/app/db';
import { admitSource as admitSourceTable } from '@/app/db/schema/admit-source';
import { organization, user } from '@/app/db/schema/auth';
import { doctor as doctorTable } from '@/app/db/schema/doctor';
import { parkedSourceVisit as parkedSourceVisitTable } from '@/app/db/schema/parked-source-visit';
import { patient as patientTable } from '@/app/db/schema/patient';
import {
  patientTreatmentPlan as patientTreatmentPlanTable,
  patientTreatmentPlanSession as patientTreatmentPlanSessionTable,
} from '@/app/db/schema/patient-treatment-plan';
import { specialty as specialtyTable } from '@/app/db/schema/specialty';
import { visit as visitTable } from '@/app/db/schema/visit';
import { visitType as visitTypeTable } from '@/app/db/schema/visit-type';
import { getDatabaseError } from '@/app/api/lib/utils/db-errors';
import type { SourceStamp } from '../../source-sync/schemas/source-sync-schema';
import type { SyncedVisitValues } from '../schemas/visit-sync-schema';
import { visitSyncRepository } from './visit-sync-repository';

const tenantA = 'tenant-a-test';
const tenantB = 'tenant-b-test';
const HASH_1 = '1'.repeat(64);
const HASH_2 = '2'.repeat(64);

type Fixtures = { doctorId: number; patientId: number; visitTypeId: number };

async function createTenant(tenantId: string) {
  await db
    .insert(organization)
    .values({ id: tenantId, name: tenantId, slug: tenantId, createdAt: new Date() })
    .onConflictDoNothing();
}

async function createDoctor(tenantId: string, registrationNumber: string) {
  const userId = randomUUID();
  await db.insert(user).values({ id: userId, name: 'Dr Anuraj', email: `${userId}@example.com` });
  const [specialty] = await db
    .insert(specialtyTable)
    .values({ name: `Ayurveda ${userId.slice(0, 6)}`, code: userId.slice(0, 6), tenantId })
    .returning({ id: specialtyTable.id });
  const [doctor] = await db
    .insert(doctorTable)
    .values({ tenantId, userId, specialtyId: specialty.id, registrationNumber })
    .returning({ id: doctorTable.id });

  return doctor.id;
}

async function createPatient(
  tenantId: string,
  mrn: string,
  isDeleted = false,
  sourceId: number | null = null
) {
  const [patient] = await db
    .insert(patientTable)
    .values({
      tenantId,
      mrn,
      sourceId,
      isDeleted,
      firstName: 'Asha',
      lastName: 'Rao',
      phone: '+971-501234567',
      registrationStatus: 'registered',
    })
    .returning({ id: patientTable.id });

  return patient.id;
}

async function createFixtures(tenantId: string): Promise<Fixtures> {
  await createTenant(tenantId);
  const [visitType] = await db
    .insert(visitTypeTable)
    .values({ tenantId, name: 'OPD Consultation', code: 'OPD' })
    .returning({ id: visitTypeTable.id });

  return {
    visitTypeId: visitType.id,
    doctorId: await createDoctor(tenantId, 'GA3674'),
    patientId: await createPatient(tenantId, 'DH-1042'),
  };
}

function stamp(sourceVersion: number, sourceHash = HASH_1, sourceId = 901): SourceStamp {
  return { sourceId, sourceVersion, sourceHash };
}

function values(fixtures: Fixtures, overrides: Partial<SyncedVisitValues> = {}): SyncedVisitValues {
  return {
    status: 'CHECKED_IN',
    doctorId: fixtures.doctorId,
    patientId: fixtures.patientId,
    visitDate: '2026-12-08',
    completedAt: null,
    cancelledAt: null,
    visitTypeId: fixtures.visitTypeId,
    checkedInAt: new Date('2026-12-08T05:30:00.000Z'),
    admitSourceId: null,
    chiefComplaint: 'Lower back pain',
    legacyVisitNumber: 'V-88',
    cancellationReason: null,
    consultationStartedAt: null,
    ...overrides,
  };
}

async function readVisit(id: number) {
  const [row] = await db.select().from(visitTable).where(eq(visitTable.id, id));
  return row;
}

let fixtures: Fixtures;

beforeEach(async () => {
  fixtures = await createFixtures(tenantA);
});

describe('visitSyncRepository lookups', () => {
  it('should find a live Patient by source id within the Tenant only', async () => {
    await createTenant(tenantB);
    const synced = await createPatient(tenantA, 'MF3001', false, 4512);
    await createPatient(tenantA, 'MF3002', true, 4513);
    await createPatient(tenantB, 'MF3001', false, 4514);

    expect(await visitSyncRepository.findPatientIdBySourceId(tenantA, 4512)).toBe(synced);
    expect(await visitSyncRepository.findPatientIdBySourceId(tenantA, 4513)).toBeUndefined();
    expect(await visitSyncRepository.findPatientIdBySourceId(tenantA, 4514)).toBeUndefined();
  });

  it('should find a Patient by MRN case-insensitively within the Tenant only', async () => {
    const other = await createFixtures(tenantB);
    await createPatient(tenantA, 'DH-2000', true);

    expect(await visitSyncRepository.findPatientIdByMrn(tenantA, 'dh-1042')).toBe(
      fixtures.patientId
    );
    expect(await visitSyncRepository.findPatientIdByMrn(tenantB, 'DH-1042')).toBe(other.patientId);
    expect(await visitSyncRepository.findPatientIdByMrn(tenantA, 'DH-2000')).toBeUndefined();
  });

  it('should find a Doctor by registration number case-insensitively', async () => {
    expect(await visitSyncRepository.findDoctorIdByRegistrationNumber(tenantA, 'ga3674')).toBe(
      fixtures.doctorId
    );
    expect(
      await visitSyncRepository.findDoctorIdByRegistrationNumber(tenantA, 'XX0000')
    ).toBeUndefined();
  });

  it('should prefer a VisitType code match over a name match', async () => {
    const [named] = await db
      .insert(visitTypeTable)
      .values({ tenantId: tenantA, name: 'FUP', code: 'FOLLOW' })
      .returning({ id: visitTypeTable.id });
    const [coded] = await db
      .insert(visitTypeTable)
      .values({ tenantId: tenantA, name: 'Follow Up', code: 'FUP' })
      .returning({ id: visitTypeTable.id });

    expect(await visitSyncRepository.findVisitTypeByCodeOrName(tenantA, 'fup')).toEqual({
      id: coded.id,
      code: 'FUP',
    });
    expect(await visitSyncRepository.findVisitTypeByCodeOrName(tenantA, 'follow up')).toEqual({
      id: coded.id,
      code: 'FUP',
    });
    expect(named.id).not.toBe(coded.id);
    expect(await visitSyncRepository.findVisitTypeByCodeOrName(tenantB, 'OPD')).toBeUndefined();
  });

  it('should find an Admit Source by code or name', async () => {
    const [admitSource] = await db
      .insert(admitSourceTable)
      .values({ tenantId: tenantA, name: 'Walk-in', code: 'WALK' })
      .returning({ id: admitSourceTable.id });

    expect(await visitSyncRepository.findAdmitSourceIdByCodeOrName(tenantA, 'walk-in')).toBe(
      admitSource.id
    );
    expect(await visitSyncRepository.findAdmitSourceIdByCodeOrName(tenantA, 'WALK')).toBe(
      admitSource.id
    );
  });
});

describe('visitSyncRepository writes', () => {
  it('should create a Visit with a Visit Number, Queue Token and source stamp', async () => {
    const id = await visitSyncRepository.createSyncedVisit(tenantA, stamp(1), values(fixtures));
    const row = await readVisit(id);

    expect(row).toMatchObject({
      tenantId: tenantA,
      sourceId: 901,
      sourceVersion: 1,
      sourceHash: HASH_1,
      status: 'CHECKED_IN',
      visitNumber: 'VST-1001',
      queueToken: 1,
      legacyVisitNumber: 'V-88',
    });
    expect(await visitSyncRepository.findVisitBySourceId(tenantA, 901)).toMatchObject({
      id,
      sourceVersion: 1,
      isDeleted: false,
    });
    expect(await visitSyncRepository.findVisitBySourceId(tenantB, 901)).toBeUndefined();
  });

  it('should keep one Visit per Source Visit per Tenant, deleted rows included', async () => {
    const id = await visitSyncRepository.createSyncedVisit(tenantA, stamp(1), values(fixtures));
    await visitSyncRepository.deleteSyncedVisit(tenantA, id, stamp(2));

    const error = await visitSyncRepository
      .createSyncedVisit(tenantA, stamp(3), values(fixtures, { status: 'COMPLETED' }))
      .catch((caught: unknown) => caught);

    expect(getDatabaseError(error)).toMatchObject({
      code: '23505',
      constraint: 'visit_tenant_source_idx',
    });

    const other = await createFixtures(tenantB);
    await expect(
      visitSyncRepository.createSyncedVisit(tenantB, stamp(1), values(other))
    ).resolves.toEqual(expect.any(Number));
  });

  it('should update only with a newer version or a changed hash', async () => {
    const id = await visitSyncRepository.createSyncedVisit(tenantA, stamp(2), values(fixtures));
    const changed = values(fixtures, { chiefComplaint: 'Neck pain' });

    const update = (version: SourceStamp) =>
      visitSyncRepository.updateSyncedVisit(tenantA, id, version, changed, 'CHECKED_IN', false);

    expect(await update(stamp(1, HASH_2))).toBe('stale');
    expect(await update(stamp(2, HASH_1))).toBe('stale');
    expect((await readVisit(id)).chiefComplaint).toBe('Lower back pain');

    expect(await update(stamp(2, HASH_2))).toBe('updated');
    expect(await readVisit(id)).toMatchObject({
      chiefComplaint: 'Neck pain',
      sourceVersion: 2,
      sourceHash: HASH_2,
    });
  });

  it('should not update another Tenant’s Visit', async () => {
    const id = await visitSyncRepository.createSyncedVisit(tenantA, stamp(1), values(fixtures));

    expect(
      await visitSyncRepository.updateSyncedVisit(
        tenantB,
        id,
        stamp(5),
        values(fixtures),
        'CHECKED_IN',
        false
      )
    ).toBe('stale');
  });

  it('should write nothing when the Visit Status changed after validation read it', async () => {
    const id = await visitSyncRepository.createSyncedVisit(tenantA, stamp(1), values(fixtures));
    const startedAt = new Date('2026-12-08T06:00:00.000Z');
    await db
      .update(visitTable)
      .set({ status: 'IN_CONSULTATION', consultationStartedAt: startedAt })
      .where(eq(visitTable.id, id));

    expect(
      await visitSyncRepository.updateSyncedVisit(
        tenantA,
        id,
        stamp(2),
        values(fixtures, { chiefComplaint: 'Neck pain' }),
        'CHECKED_IN',
        false
      )
    ).toBe('status-changed');
    expect(await readVisit(id)).toMatchObject({
      status: 'IN_CONSULTATION',
      consultationStartedAt: startedAt,
      chiefComplaint: 'Lower back pain',
      sourceVersion: 1,
    });
  });

  it('should reallocate the Queue Token when asked', async () => {
    const first = await visitSyncRepository.createSyncedVisit(tenantA, stamp(1), values(fixtures));
    const secondPatient = await createPatient(tenantA, 'DH-1043');
    const second = await visitSyncRepository.createSyncedVisit(
      tenantA,
      stamp(1, HASH_1, 902),
      values(fixtures, { patientId: secondPatient, visitDate: '2026-12-09' })
    );

    expect((await readVisit(second)).queueToken).toBe(1);

    await visitSyncRepository.updateSyncedVisit(
      tenantA,
      second,
      stamp(2, HASH_1, 902),
      values(fixtures, { patientId: secondPatient }),
      'CHECKED_IN',
      true
    );

    expect((await readVisit(first)).queueToken).toBe(1);
    expect(await readVisit(second)).toMatchObject({ visitDate: '2026-12-08', queueToken: 2 });
  });

  it('should soft-delete on remove and restore on a newer upsert', async () => {
    const id = await visitSyncRepository.createSyncedVisit(tenantA, stamp(1), values(fixtures));

    expect(await visitSyncRepository.deleteSyncedVisit(tenantA, id, stamp(1))).toBe(false);
    expect(await visitSyncRepository.deleteSyncedVisit(tenantA, id, stamp(2))).toBe(true);

    const removed = await readVisit(id);
    expect(removed).toMatchObject({ isDeleted: true, sourceVersion: 2 });
    expect(removed.deletedOn).toBeInstanceOf(Date);
    expect(await visitSyncRepository.findVisitBySourceId(tenantA, 901)).toMatchObject({
      id,
      isDeleted: true,
    });

    expect(
      await visitSyncRepository.updateSyncedVisit(
        tenantA,
        id,
        stamp(2, HASH_2),
        values(fixtures),
        'CHECKED_IN',
        true
      )
    ).toBe('stale');
    expect(await readVisit(id)).toMatchObject({ isDeleted: true, sourceVersion: 2 });

    expect(
      await visitSyncRepository.updateSyncedVisit(
        tenantA,
        id,
        stamp(3),
        values(fixtures),
        'CHECKED_IN',
        true
      )
    ).toBe('updated');
    expect(await readVisit(id)).toMatchObject({ isDeleted: false, deletedOn: null });
  });

  async function startSessionIn(visitId: number) {
    const [plan] = await db
      .insert(patientTreatmentPlanTable)
      .values({
        tenantId: tenantA,
        patientId: fixtures.patientId,
        treatmentName: 'Abhyanga Therapy',
        treatmentCode: 'ABHY',
        sessionStructure: 'REPEATABLE',
        totalSessions: 1,
      })
      .returning({ id: patientTreatmentPlanTable.id });
    const [session] = await db
      .insert(patientTreatmentPlanSessionTable)
      .values({
        tenantId: tenantA,
        patientTreatmentPlanId: plan.id,
        sessionNumber: 1,
        procedure: 'Abhyanga Therapy',
        startedVisitId: visitId,
        startedAt: new Date('2026-12-08T06:00:00.000Z'),
      })
      .returning({ id: patientTreatmentPlanSessionTable.id });

    return session.id;
  }

  async function readSession(id: number) {
    const [row] = await db
      .select({
        startedVisitId: patientTreatmentPlanSessionTable.startedVisitId,
        completedVisitId: patientTreatmentPlanSessionTable.completedVisitId,
        completionStatus: patientTreatmentPlanSessionTable.completionStatus,
      })
      .from(patientTreatmentPlanSessionTable)
      .where(eq(patientTreatmentPlanSessionTable.id, id));
    return row;
  }

  it('should complete the Sessions started in a Visit the sync completes', async () => {
    const id = await visitSyncRepository.createSyncedVisit(tenantA, stamp(1), values(fixtures));
    const sessionId = await startSessionIn(id);

    await visitSyncRepository.updateSyncedVisit(
      tenantA,
      id,
      stamp(2),
      values(fixtures, { status: 'COMPLETED', completedAt: new Date('2026-12-08T07:00:00Z') }),
      'CHECKED_IN',
      false
    );

    expect(await readSession(sessionId)).toMatchObject({
      completionStatus: 'COMPLETED',
      completedVisitId: id,
    });
  });

  it('should return the Sessions started in a Visit the sync cancels to pending', async () => {
    const id = await visitSyncRepository.createSyncedVisit(tenantA, stamp(1), values(fixtures));
    const sessionId = await startSessionIn(id);

    await visitSyncRepository.updateSyncedVisit(
      tenantA,
      id,
      stamp(2),
      values(fixtures, { status: 'CANCELLED', cancelledAt: new Date('2026-12-08T07:00:00Z') }),
      'CHECKED_IN',
      false
    );

    expect(await readSession(sessionId)).toMatchObject({
      completionStatus: 'PENDING',
      startedVisitId: null,
    });
  });

  it('should leave started Sessions alone when the update is stale', async () => {
    const id = await visitSyncRepository.createSyncedVisit(tenantA, stamp(2), values(fixtures));
    const sessionId = await startSessionIn(id);

    expect(
      await visitSyncRepository.updateSyncedVisit(
        tenantA,
        id,
        stamp(1),
        values(fixtures, { status: 'CANCELLED', cancelledAt: new Date('2026-12-08T07:00:00Z') }),
        'CHECKED_IN',
        false
      )
    ).toBe('stale');
    expect(await readSession(sessionId)).toMatchObject({ startedVisitId: id });
  });

  it('should refuse a second Active Visit for the same Patient', async () => {
    await visitSyncRepository.createSyncedVisit(tenantA, stamp(1), values(fixtures));

    const error = await visitSyncRepository
      .createSyncedVisit(tenantA, stamp(1, HASH_1, 902), values(fixtures))
      .catch((caught: unknown) => caught);

    expect(getDatabaseError(error)).toMatchObject({ constraint: 'visit_active_patient_idx' });
    expect(
      await db
        .select({ id: visitTable.id })
        .from(visitTable)
        .where(and(eq(visitTable.tenantId, tenantA), eq(visitTable.sourceId, 902)))
    ).toEqual([]);
  });
});

async function readParked(tenantId: string) {
  return db
    .select({
      sourceId: parkedSourceVisitTable.sourceId,
      sourceVersion: parkedSourceVisitTable.sourceVersion,
      message: parkedSourceVisitTable.message,
    })
    .from(parkedSourceVisitTable)
    .where(eq(parkedSourceVisitTable.tenantId, tenantId));
}

function parked(sourceVersion: number, sourceHash = HASH_1, sourceId = 901) {
  return {
    stamp: stamp(sourceVersion, sourceHash, sourceId),
    mrn: 'MF3001',
    message: { sourceId, sourceVersion },
    patientSourceId: 4512,
  };
}

describe('visitSyncRepository parked Visits', () => {
  it('should keep only the newest parked version of a Source Visit', async () => {
    await visitSyncRepository.parkVisit(tenantA, parked(2));
    await visitSyncRepository.parkVisit(tenantA, parked(1, HASH_2));
    await visitSyncRepository.parkVisit(tenantA, parked(2, HASH_1));

    expect(await readParked(tenantA)).toEqual([
      { sourceId: 901, sourceVersion: 2, message: { sourceId: 901, sourceVersion: 2 } },
    ]);

    await visitSyncRepository.parkVisit(tenantA, parked(3));

    expect(await readParked(tenantA)).toMatchObject([{ sourceVersion: 3 }]);
  });

  it('should find parked Visits by Patient source id or MRN, within the Tenant only', async () => {
    await createTenant(tenantB);
    await visitSyncRepository.parkVisit(tenantA, parked(1, HASH_1, 901));
    await visitSyncRepository.parkVisit(tenantA, {
      ...parked(1, HASH_1, 902),
      patientSourceId: 9999,
      mrn: 'mf3001',
    });
    await visitSyncRepository.parkVisit(tenantA, {
      ...parked(1, HASH_1, 903),
      patientSourceId: 7777,
      mrn: 'MF7777',
    });
    await visitSyncRepository.parkVisit(tenantB, parked(1, HASH_1, 904));

    const found = await visitSyncRepository.findParkedVisitsForPatient(tenantA, 4512, 'MF3001');

    expect(found.map((row) => row.sourceId)).toEqual([901, 902]);
    expect(
      (await visitSyncRepository.findParkedVisitsForPatient(tenantA, 4512, null)).map(
        (row) => row.sourceId
      )
    ).toEqual([901]);
  });

  it('should delete a parked Visit only up to the version that settled it', async () => {
    await visitSyncRepository.parkVisit(tenantA, parked(3));

    await visitSyncRepository.deleteParkedVisit(tenantA, stamp(2));
    await visitSyncRepository.deleteParkedVisit(tenantB, stamp(9));
    expect(await readParked(tenantA)).toHaveLength(1);

    await visitSyncRepository.deleteParkedVisit(tenantA, stamp(3));
    expect(await readParked(tenantA)).toEqual([]);
  });
});
