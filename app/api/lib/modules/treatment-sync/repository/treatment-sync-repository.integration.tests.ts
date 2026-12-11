import { and, asc, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { db } from '@/app/db';
import { organization } from '@/app/db/schema/auth';
import { parkedSourceTreatmentRecord as parkedTable } from '@/app/db/schema/parked-source-treatment-record';
import { patient as patientTable } from '@/app/db/schema/patient';
import {
  patientTreatmentPlan as planTable,
  patientTreatmentPlanSession as sessionTable,
} from '@/app/db/schema/patient-treatment-plan';
import {
  treatment as treatmentTable,
  treatmentSession as templateTable,
} from '@/app/db/schema/treatment';
import { visit as visitTable } from '@/app/db/schema/visit';
import { visitType as visitTypeTable } from '@/app/db/schema/visit-type';
import { getDatabaseError } from '@/app/api/lib/utils/db-errors';
import type { SourceStamp } from '../../source-sync/schemas/source-sync-schema';
import type { SyncedPlanValues, SyncedSessionValues } from '../schemas/treatment-sync-schema';
import { treatmentSyncRepository } from './treatment-sync-repository';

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

async function createPatient(tenantId: string, mrn: string, sourceId: number | null = null) {
  const [row] = await db
    .insert(patientTable)
    .values({
      tenantId,
      mrn,
      sourceId,
      firstName: 'Asha',
      lastName: 'Rao',
      phone: '+971-501234567',
      registrationStatus: 'registered',
    })
    .returning({ id: patientTable.id });

  return row.id;
}

async function createTreatment(tenantId: string, code: string, name: string, sessions: number) {
  const [row] = await db
    .insert(treatmentTable)
    .values({ tenantId, code, name, sessionStructure: 'SEQUENCED' })
    .returning({ id: treatmentTable.id });
  await db.insert(templateTable).values(
    Array.from({ length: sessions }, (_, index) => ({
      tenantId,
      treatmentId: row.id,
      sessionNumber: index + 1,
      label: `${name} ${index + 1}`,
      procedure: `Procedure ${index + 1}`,
      durationMinutes: 45,
    }))
  );

  return row.id;
}

async function createVisit(tenantId: string, patientId: number, sourceId: number) {
  const [visitType] = await db
    .insert(visitTypeTable)
    .values({ tenantId, name: `Procedure ${sourceId}`, code: `P${sourceId}` })
    .returning({ id: visitTypeTable.id });
  const [row] = await db
    .insert(visitTable)
    .values({
      tenantId,
      patientId,
      sourceId,
      status: 'CHECKED_IN',
      visitDate: '2026-12-08',
      visitNumber: `VST-${sourceId}`,
      queueToken: sourceId,
      visitTypeId: visitType.id,
      checkedInAt: new Date('2026-12-08T05:30:00.000Z'),
    })
    .returning({ id: visitTable.id });

  return row.id;
}

function stamp(sourceVersion: number, sourceHash = HASH_1, sourceId = 77): SourceStamp {
  return { sourceId, sourceVersion, sourceHash };
}

function planValues(
  patientId: number,
  overrides: Partial<SyncedPlanValues> = {}
): SyncedPlanValues {
  return {
    patientId,
    treatmentId: null,
    treatmentName: 'Abhyanga',
    treatmentCode: 'ABH',
    sessionStructure: 'REPEATABLE',
    totalSessions: 3,
    statusOverride: null,
    assignedAt: new Date('2026-12-01T04:30:00.000Z'),
    templates: [],
    ...overrides,
  };
}

const completed: SyncedSessionValues = {
  completionStatus: 'COMPLETED',
  completionSource: 'SOURCE_SYNC',
  completedVisitId: null,
  completedAt: new Date('2026-12-08T06:15:00.000Z'),
  startedVisitId: null,
  startedAt: null,
  durationMinutes: 50,
};

async function readPlan(id: number) {
  const [row] = await db.select().from(planTable).where(eq(planTable.id, id));
  return row;
}

async function readSessions(planId: number) {
  return db
    .select()
    .from(sessionTable)
    .where(eq(sessionTable.patientTreatmentPlanId, planId))
    .orderBy(asc(sessionTable.id));
}

let patientId: number;

beforeEach(async () => {
  await createTenant(tenantA);
  patientId = await createPatient(tenantA, 'DH-1042', 4512);
});

describe('treatmentSyncRepository lookups', () => {
  it('should find a Patient by source id or MRN within the Tenant only', async () => {
    await createTenant(tenantB);
    await createPatient(tenantB, 'MF3001', 4600);

    expect(await treatmentSyncRepository.findPatientIdBySourceId(tenantA, 4512)).toBe(patientId);
    expect(await treatmentSyncRepository.findPatientIdByMrn(tenantA, 'dh-1042')).toBe(patientId);
    expect(await treatmentSyncRepository.findPatientIdBySourceId(tenantA, 4600)).toBeUndefined();
    expect(await treatmentSyncRepository.findPatientIdByMrn(tenantA, 'MF3001')).toBeUndefined();
  });

  it('should match a Treatment by code before name, with its templates in order', async () => {
    const byName = await createTreatment(tenantA, 'OTHER', 'ABH', 1);
    const byCode = await createTreatment(tenantA, 'ABH', 'Abhyanga', 2);

    expect(await treatmentSyncRepository.findTreatment(tenantA, 'abh', null)).toMatchObject({
      id: byCode,
      sessionStructure: 'SEQUENCED',
      templates: [
        { sessionNumber: 1, label: 'Abhyanga 1' },
        { sessionNumber: 2, label: 'Abhyanga 2' },
      ],
    });
    expect(await treatmentSyncRepository.findTreatment(tenantA, null, 'abhyanga')).toMatchObject({
      id: byCode,
    });
    expect(await treatmentSyncRepository.findTreatment(tenantA, 'NONE', 'ABH')).toMatchObject({
      id: byName,
    });
    expect(await treatmentSyncRepository.findTreatment(tenantB, 'ABH', null)).toBeUndefined();
  });

  it('should find a synced Visit by source id, not a deleted one', async () => {
    const visitId = await createVisit(tenantA, patientId, 15834);

    expect(await treatmentSyncRepository.findVisitIdBySourceId(tenantA, 15834)).toBe(visitId);
    await db.update(visitTable).set({ isDeleted: true }).where(eq(visitTable.id, visitId));
    expect(await treatmentSyncRepository.findVisitIdBySourceId(tenantA, 15834)).toBeUndefined();
  });
});

describe('treatmentSyncRepository plans', () => {
  it('should create a plan dated to its assignment with one pending session per planned session', async () => {
    const planId = await treatmentSyncRepository.createSyncedPlan(
      tenantA,
      stamp(1),
      planValues(patientId)
    );

    expect(await readPlan(planId)).toMatchObject({
      tenantId: tenantA,
      patientId,
      treatmentName: 'Abhyanga',
      treatmentCode: 'ABH',
      sourceId: 77,
      sourceVersion: 1,
      createdOn: new Date('2026-12-01T04:30:00.000Z'),
    });
    expect(
      (await readSessions(planId)).map((s) => [s.sessionNumber, s.label, s.completionStatus])
    ).toEqual([
      [1, 'Abhyanga', 'PENDING'],
      [2, 'Abhyanga', 'PENDING'],
      [3, 'Abhyanga', 'PENDING'],
    ]);
    expect(await treatmentSyncRepository.findPlanBySourceId(tenantA, 77)).toMatchObject({
      id: planId,
      patientId,
      isDeleted: false,
    });
    expect(await treatmentSyncRepository.findPlanBySourceId(tenantB, 77)).toBeUndefined();
  });

  it("should copy a Sequenced Treatment's templates into its sessions", async () => {
    const treatmentId = await createTreatment(tenantA, 'ABH', 'Abhyanga', 2);
    const treatment = await treatmentSyncRepository.findTreatment(tenantA, 'ABH', null);
    const planId = await treatmentSyncRepository.createSyncedPlan(
      tenantA,
      stamp(1),
      planValues(patientId, {
        treatmentId,
        sessionStructure: 'SEQUENCED',
        templates: treatment!.templates,
      })
    );

    expect(
      (await readSessions(planId)).map((s) => [s.label, s.procedure, s.durationMinutes])
    ).toEqual([
      ['Abhyanga 1', 'Procedure 1', 45],
      ['Abhyanga 2', 'Procedure 2', 45],
      ['Abhyanga 2', 'Procedure 2', 45],
    ]);
  });

  it('should reject a second plan for one Source treatment', async () => {
    await treatmentSyncRepository.createSyncedPlan(tenantA, stamp(1), planValues(patientId));

    const error = await treatmentSyncRepository
      .createSyncedPlan(tenantA, stamp(2), planValues(patientId))
      .catch((caught: unknown) => caught);

    expect(getDatabaseError(error)).toMatchObject({
      code: '23505',
      constraint: 'patient_treatment_plan_tenant_source_idx',
    });
  });

  it('should update a plan, stop it, and grow or shrink its pending sessions', async () => {
    const planId = await treatmentSyncRepository.createSyncedPlan(
      tenantA,
      stamp(1),
      planValues(patientId)
    );

    expect(
      await treatmentSyncRepository.updateSyncedPlan(
        tenantA,
        planId,
        stamp(2),
        planValues(patientId, { totalSessions: 5, statusOverride: 'STOPPED' })
      )
    ).toBe('updated');
    expect(await readPlan(planId)).toMatchObject({ totalSessions: 5, statusOverride: 'STOPPED' });
    expect((await readSessions(planId)).filter((s) => !s.isDeleted)).toHaveLength(5);

    expect(
      await treatmentSyncRepository.updateSyncedPlan(
        tenantA,
        planId,
        stamp(3),
        planValues(patientId, { totalSessions: 2 })
      )
    ).toBe('updated');
    expect(
      (await readSessions(planId)).filter((s) => !s.isDeleted).map((s) => s.sessionNumber)
    ).toEqual([1, 2]);
  });

  it('should skip an older or repeated change', async () => {
    const planId = await treatmentSyncRepository.createSyncedPlan(
      tenantA,
      stamp(2),
      planValues(patientId)
    );

    expect(
      await treatmentSyncRepository.updateSyncedPlan(
        tenantA,
        planId,
        stamp(1),
        planValues(patientId)
      )
    ).toBe('stale');
    expect(
      await treatmentSyncRepository.updateSyncedPlan(
        tenantA,
        planId,
        stamp(2),
        planValues(patientId)
      )
    ).toBe('stale');
    expect(
      await treatmentSyncRepository.updateSyncedPlan(
        tenantA,
        planId,
        stamp(2, HASH_2),
        planValues(patientId)
      )
    ).toBe('updated');
  });

  it('should not drop a session that was completed', async () => {
    const planId = await treatmentSyncRepository.createSyncedPlan(
      tenantA,
      stamp(1),
      planValues(patientId)
    );
    const sessions = await readSessions(planId);
    await treatmentSyncRepository.writeSyncedSession(
      tenantA,
      sessions[2].id,
      null,
      stamp(1, HASH_1, 503),
      completed
    );

    expect(
      await treatmentSyncRepository.updateSyncedPlan(
        tenantA,
        planId,
        stamp(2),
        planValues(patientId, { totalSessions: 2 })
      )
    ).toBe('sessions-in-use');
    expect(await readPlan(planId)).toMatchObject({ totalSessions: 3, sourceVersion: 1 });
  });

  it('should hide a removed plan and bring it back with a newer change', async () => {
    const planId = await treatmentSyncRepository.createSyncedPlan(
      tenantA,
      stamp(1),
      planValues(patientId)
    );

    expect(await treatmentSyncRepository.removeSyncedPlan(tenantA, planId, stamp(2))).toBe(true);
    expect(await readPlan(planId)).toMatchObject({ isDeleted: true, sourceVersion: 2 });
    expect(await treatmentSyncRepository.removeSyncedPlan(tenantA, planId, stamp(2))).toBe(false);
    expect(
      await treatmentSyncRepository.updateSyncedPlan(
        tenantA,
        planId,
        stamp(2, HASH_2),
        planValues(patientId)
      )
    ).toBe('stale');
    expect(
      await treatmentSyncRepository.updateSyncedPlan(
        tenantA,
        planId,
        stamp(3),
        planValues(patientId)
      )
    ).toBe('updated');
    expect(await readPlan(planId)).toMatchObject({ isDeleted: false, deletedOn: null });
    expect((await readSessions(planId)).filter((s) => !s.isDeleted)).toHaveLength(3);
  });
});

describe('treatmentSyncRepository sessions', () => {
  async function plan() {
    const planId = await treatmentSyncRepository.createSyncedPlan(
      tenantA,
      stamp(1),
      planValues(patientId)
    );
    return { planId, sessions: await readSessions(planId) };
  }

  it('should find the session row by number in a live plan only', async () => {
    const { planId, sessions } = await plan();

    expect(await treatmentSyncRepository.findTargetSession(tenantA, planId, 2)).toEqual({
      id: sessions[1].id,
      sourceId: null,
      isReserved: false,
    });
    expect(await treatmentSyncRepository.findTargetSession(tenantA, planId, 4)).toBeUndefined();
    expect(await treatmentSyncRepository.findTargetSession(tenantB, planId, 2)).toBeUndefined();

    await db.update(planTable).set({ isDeleted: true }).where(eq(planTable.id, planId));
    expect(await treatmentSyncRepository.findTargetSession(tenantA, planId, 2)).toBeUndefined();
  });

  it('should complete a session linked to its Visit and find it by source id', async () => {
    const { sessions } = await plan();
    const visitId = await createVisit(tenantA, patientId, 15834);

    expect(
      await treatmentSyncRepository.writeSyncedSession(
        tenantA,
        sessions[0].id,
        null,
        stamp(1, HASH_1, 501),
        {
          ...completed,
          completedVisitId: visitId,
        }
      )
    ).toBe('updated');

    const [row] = await db.select().from(sessionTable).where(eq(sessionTable.id, sessions[0].id));
    expect(row).toMatchObject({
      completionStatus: 'COMPLETED',
      completionSource: 'SOURCE_SYNC',
      completedVisitId: visitId,
      durationMinutes: 50,
      sourceId: 501,
    });
    expect(await treatmentSyncRepository.findSessionBySourceId(tenantA, 501)).toMatchObject({
      id: sessions[0].id,
      sessionNumber: 1,
    });
  });

  it('should keep the duration when none is sent, and skip an older change', async () => {
    const { sessions } = await plan();
    const id = sessions[0].id;
    await db.update(sessionTable).set({ durationMinutes: 30 }).where(eq(sessionTable.id, id));

    await treatmentSyncRepository.writeSyncedSession(tenantA, id, null, stamp(2, HASH_1, 501), {
      ...completed,
      durationMinutes: null,
    });

    expect(
      await treatmentSyncRepository.writeSyncedSession(
        tenantA,
        id,
        id,
        stamp(1, HASH_1, 501),
        completed
      )
    ).toBe('stale');
    const [row] = await db.select().from(sessionTable).where(eq(sessionTable.id, id));
    expect(row).toMatchObject({ durationMinutes: 30, sourceVersion: 2 });
  });

  it('should move a Source session to another row, returning the old one to pending', async () => {
    const { sessions } = await plan();
    await treatmentSyncRepository.writeSyncedSession(
      tenantA,
      sessions[0].id,
      null,
      stamp(1, HASH_1, 501),
      completed
    );

    expect(
      await treatmentSyncRepository.writeSyncedSession(
        tenantA,
        sessions[1].id,
        sessions[0].id,
        stamp(2, HASH_1, 501),
        completed
      )
    ).toBe('updated');

    const rows = await readSessions(sessions[0].patientTreatmentPlanId);
    expect(rows.map((s) => [s.sourceId, s.completionStatus])).toEqual([
      [null, 'PENDING'],
      [501, 'COMPLETED'],
      [null, 'PENDING'],
    ]);
  });

  it('should not take a row another Source session holds', async () => {
    const { sessions } = await plan();
    await treatmentSyncRepository.writeSyncedSession(
      tenantA,
      sessions[0].id,
      null,
      stamp(1, HASH_1, 501),
      completed
    );

    expect(
      await treatmentSyncRepository.writeSyncedSession(
        tenantA,
        sessions[0].id,
        null,
        stamp(1, HASH_1, 502),
        completed
      )
    ).toBe('taken');
  });

  it('should start at most one session of a plan in one Visit', async () => {
    const { sessions } = await plan();
    const visitId = await createVisit(tenantA, patientId, 15834);
    const started = {
      ...completed,
      completionStatus: 'PENDING' as const,
      completionSource: null,
      completedAt: null,
      startedVisitId: visitId,
      startedAt: new Date(),
    };
    await treatmentSyncRepository.writeSyncedSession(
      tenantA,
      sessions[0].id,
      null,
      stamp(1, HASH_1, 501),
      started
    );

    const error = await treatmentSyncRepository
      .writeSyncedSession(tenantA, sessions[1].id, null, stamp(1, HASH_1, 502), started)
      .catch((caught: unknown) => caught);

    expect(getDatabaseError(error)).toMatchObject({
      code: '23505',
      constraint: 'patient_treatment_plan_session_tenant_plan_started_visit_idx',
    });
  });

  it('should release a removed Source session back to pending, once', async () => {
    const { sessions } = await plan();
    const id = sessions[0].id;
    await treatmentSyncRepository.writeSyncedSession(
      tenantA,
      id,
      null,
      stamp(1, HASH_1, 501),
      completed
    );

    expect(
      await treatmentSyncRepository.releaseSyncedSession(tenantA, id, stamp(1, HASH_1, 501))
    ).toBe(false);
    expect(
      await treatmentSyncRepository.releaseSyncedSession(tenantA, id, stamp(2, HASH_1, 501))
    ).toBe(true);

    const [row] = await db.select().from(sessionTable).where(eq(sessionTable.id, id));
    expect(row).toMatchObject({
      sourceId: null,
      completionStatus: 'PENDING',
      completionSource: null,
    });
    expect(
      await treatmentSyncRepository.releaseSyncedSession(tenantA, id, stamp(3, HASH_1, 501))
    ).toBe(false);
  });
});

describe('treatmentSyncRepository parking', () => {
  const parked = (sourceVersion: number, overrides = {}) => ({
    recordType: 'treatment' as const,
    stamp: stamp(sourceVersion),
    waitsFor: 'patient' as const,
    waitsForSourceId: 4600,
    mrn: 'DH-2001',
    message: { sourceVersion },
    ...overrides,
  });

  it('should park a record, keep the newest version and find it by source id or MRN', async () => {
    await treatmentSyncRepository.parkRecord(tenantA, parked(2));
    await treatmentSyncRepository.parkRecord(tenantA, parked(1));

    expect(
      await treatmentSyncRepository.findParkedWaitingFor(tenantA, 'patient', 4600, null)
    ).toEqual([{ sourceId: 77, message: { sourceVersion: 2 } }]);
    expect(
      await treatmentSyncRepository.findParkedWaitingFor(tenantA, 'patient', 9999, 'dh-2001')
    ).toHaveLength(1);
    expect(
      await treatmentSyncRepository.findParkedWaitingFor(tenantA, 'treatment', 4600, null)
    ).toEqual([]);
    expect(
      await treatmentSyncRepository.findParkedWaitingFor(tenantB, 'patient', 4600, null)
    ).toEqual([]);
  });

  it('should delete a parked record only for a version at least as new', async () => {
    await treatmentSyncRepository.parkRecord(tenantA, parked(2));
    await treatmentSyncRepository.parkRecord(
      tenantA,
      parked(1, { recordType: 'treatment-session', waitsFor: 'treatment' })
    );

    await treatmentSyncRepository.deleteParkedRecord(tenantA, 'treatment', stamp(1));
    expect(
      await db.select().from(parkedTable).where(eq(parkedTable.recordType, 'treatment'))
    ).toHaveLength(1);

    await treatmentSyncRepository.deleteParkedRecord(tenantA, 'treatment', stamp(2));
    const left = await db
      .select()
      .from(parkedTable)
      .where(and(eq(parkedTable.tenantId, tenantA)));
    expect(left.map((row) => row.recordType)).toEqual(['treatment-session']);
  });
});
