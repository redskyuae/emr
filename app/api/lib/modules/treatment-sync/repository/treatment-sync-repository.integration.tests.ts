import { and, asc, eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { db } from '@/app/db';
import { appointment as appointmentTable } from '@/app/db/schema/appointment';
import { appointmentStatus as appointmentStatusTable } from '@/app/db/schema/appointment-status';
import { organization } from '@/app/db/schema/auth';
import { parkedSourceTreatmentRecord as parkedTable } from '@/app/db/schema/parked-source-treatment-record';
import { patient as patientTable } from '@/app/db/schema/patient';
import {
  patientTreatmentPlan as planTable,
  patientTreatmentPlanSession as sessionTable,
  patientTreatmentPlanSessionReservation as reservationTable,
} from '@/app/db/schema/patient-treatment-plan';
import {
  treatment as treatmentTable,
  treatmentSession as templateTable,
} from '@/app/db/schema/treatment';
import { visit as visitTable } from '@/app/db/schema/visit';
import { visitType as visitTypeTable } from '@/app/db/schema/visit-type';
import { getDatabaseError } from '@/app/api/lib/utils/db-errors';
import { sourceSyncRepository } from '../../source-sync/repository/source-sync-repository';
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

async function createAppointment(tenantId: string, patientId: number) {
  const [status] = await db
    .insert(appointmentStatusTable)
    .values({ tenantId, name: 'Scheduled', code: 'SCH', category: 'SCHEDULED' })
    .returning({ id: appointmentStatusTable.id });
  const [row] = await db
    .insert(appointmentTable)
    .values({
      tenantId,
      patientId,
      bookingPath: 'PROCEDURE',
      bookingNumber: 'APT-1001',
      appointmentStatusId: status.id,
      slotDate: '2026-12-15',
      startTime: '09:00',
      endTime: '10:00',
    })
    .returning({ id: appointmentTable.id });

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
    sourceVisitId: null,
    assignedVisitId: null,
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
  sourceVisitId: null,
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
    expect(await treatmentSyncRepository.findPatientByMrn(tenantA, 'dh-1042')).toEqual({
      id: patientId,
      sourceId: 4512,
    });
    expect(await treatmentSyncRepository.findPatientIdBySourceId(tenantA, 4600)).toBeUndefined();
    expect(await treatmentSyncRepository.findPatientByMrn(tenantA, 'MF3001')).toBeUndefined();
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

    expect(await treatmentSyncRepository.findVisitBySourceId(tenantA, 15834)).toEqual({
      id: visitId,
      patientId,
    });
    await db.update(visitTable).set({ isDeleted: true }).where(eq(visitTable.id, visitId));
    expect(await treatmentSyncRepository.findVisitBySourceId(tenantA, 15834)).toBeUndefined();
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

  it('should record the Visit a plan was assigned in, and keep a later link on update', async () => {
    const planId = await treatmentSyncRepository.createSyncedPlan(
      tenantA,
      stamp(1),
      planValues(patientId, { sourceVisitId: 15843 })
    );
    expect(await readPlan(planId)).toMatchObject({ sourceVisitId: 15843, assignedVisitId: null });

    const visitId = await createVisit(tenantA, patientId, 15843);
    expect(await treatmentSyncRepository.findUnlinkedSourceVisitIds(tenantA, patientId)).toEqual([
      15843,
    ]);
    expect(
      await treatmentSyncRepository.linkSourceVisitPlans(tenantB, 15843, { id: visitId, patientId })
    ).toEqual([]);
    expect(
      await treatmentSyncRepository.linkSourceVisitPlans(tenantA, 15843, { id: visitId, patientId })
    ).toEqual([77]);
    expect(await readPlan(planId)).toMatchObject({ assignedVisitId: visitId });
    expect(await treatmentSyncRepository.findUnlinkedSourceVisitIds(tenantA, patientId)).toEqual(
      []
    );

    // A newer change naming the same Source Visit keeps the link; another Visit drops it.
    await treatmentSyncRepository.updateSyncedPlan(
      tenantA,
      planId,
      stamp(2),
      planValues(patientId, { sourceVisitId: 15843 })
    );
    expect(await readPlan(planId)).toMatchObject({ assignedVisitId: visitId });
    await treatmentSyncRepository.updateSyncedPlan(
      tenantA,
      planId,
      stamp(3),
      planValues(patientId, { sourceVisitId: 15844 })
    );
    expect(await readPlan(planId)).toMatchObject({ sourceVisitId: 15844, assignedVisitId: null });
  });

  it("should not link a plan to another Patient's Visit", async () => {
    const other = await createPatient(tenantA, 'DH-2002', 4513);
    const planId = await treatmentSyncRepository.createSyncedPlan(
      tenantA,
      stamp(1),
      planValues(patientId, { sourceVisitId: 15843 })
    );
    const visitId = await createVisit(tenantA, other, 15843);

    expect(
      await treatmentSyncRepository.linkSourceVisitPlans(tenantA, 15843, {
        id: visitId,
        patientId: other,
      })
    ).toEqual([]);
    expect(await readPlan(planId)).toMatchObject({ assignedVisitId: null });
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

  it('should not drop a session completed in the EMR, or one a Source session holds', async () => {
    const planId = await treatmentSyncRepository.createSyncedPlan(
      tenantA,
      stamp(1),
      planValues(patientId)
    );
    const sessions = await readSessions(planId);
    await db
      .update(sessionTable)
      .set({ completionStatus: 'COMPLETED', completionSource: 'LEGACY_IMPORT' })
      .where(eq(sessionTable.id, sessions[2].id));
    const shrink = (version: number) =>
      treatmentSyncRepository.updateSyncedPlan(
        tenantA,
        planId,
        stamp(version),
        planValues(patientId, { totalSessions: 2 })
      );

    expect(await shrink(2)).toBe('sessions-in-use');

    await db
      .update(sessionTable)
      .set({ completionStatus: 'PENDING', completionSource: null, sourceId: 503 })
      .where(eq(sessionTable.id, sessions[2].id));
    expect(await shrink(2)).toBe('sessions-in-use');
  });

  it('should not drop a booked session, and say so apart from sessions in use', async () => {
    const planId = await treatmentSyncRepository.createSyncedPlan(
      tenantA,
      stamp(1),
      planValues(patientId)
    );
    const sessions = await readSessions(planId);
    const appointmentId = await createAppointment(tenantA, patientId);
    await db.insert(reservationTable).values({
      tenantId: tenantA,
      appointmentId,
      patientTreatmentPlanSessionId: sessions[2].id,
    });

    expect(
      await treatmentSyncRepository.updateSyncedPlan(
        tenantA,
        planId,
        stamp(2),
        planValues(patientId, { totalSessions: 2 })
      )
    ).toBe('sessions-booked');
    expect(await readPlan(planId)).toMatchObject({ totalSessions: 3, sourceVersion: 1 });
  });

  it('should move the Appointment that booked a session with its Source status', async () => {
    const planId = await treatmentSyncRepository.createSyncedPlan(
      tenantA,
      stamp(1),
      planValues(patientId)
    );
    const [session] = await readSessions(planId);
    const appointmentId = await createAppointment(tenantA, patientId);
    const [scheduled, done] = await db
      .insert(appointmentStatusTable)
      .values([
        { tenantId: tenantA, name: 'System', code: 'SYS', category: 'SCHEDULED', isSystem: true },
        { tenantId: tenantA, name: 'Done', code: 'CMP', category: 'COMPLETED', isSystem: true },
      ])
      .returning({ id: appointmentStatusTable.id });
    await db
      .update(appointmentTable)
      .set({ patientTreatmentPlanId: planId, patientTreatmentPlanSessionId: session.id })
      .where(eq(appointmentTable.id, appointmentId));
    await db
      .insert(reservationTable)
      .values({ tenantId: tenantA, appointmentId, patientTreatmentPlanSessionId: session.id });
    const statusId = async () => {
      const [row] = await db
        .select({ statusId: appointmentTable.appointmentStatusId })
        .from(appointmentTable)
        .where(eq(appointmentTable.id, appointmentId));
      return row.statusId;
    };

    await treatmentSyncRepository.writeSyncedSession(
      tenantA,
      session.id,
      stamp(1, HASH_1, 501),
      completed
    );
    expect(await statusId()).toBe(done.id);

    await treatmentSyncRepository.releaseSyncedSession(tenantA, session.id, stamp(2, HASH_2, 501));
    expect(await statusId()).toBe(scheduled.id);
  });

  it.each(['releasing', 'moving'] as const)(
    'should wait for the Appointment before locking its session when %s a Source session',
    async (operation) => {
      const planId = await treatmentSyncRepository.createSyncedPlan(
        tenantA,
        stamp(1),
        planValues(patientId)
      );
      const [session, target] = await readSessions(planId);
      const appointmentId = await createAppointment(tenantA, patientId);
      await db
        .update(appointmentTable)
        .set({ patientTreatmentPlanId: planId, patientTreatmentPlanSessionId: session.id })
        .where(eq(appointmentTable.id, appointmentId));
      await treatmentSyncRepository.writeSyncedSession(
        tenantA,
        session.id,
        stamp(1, HASH_1, 501),
        completed
      );

      let write: Promise<unknown> | undefined;
      await db.transaction(async (tx) => {
        const {
          rows: [{ pid }],
        } = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
        await tx
          .select({ id: appointmentTable.id })
          .from(appointmentTable)
          .where(eq(appointmentTable.id, appointmentId))
          .for('update');

        const next = stamp(2, HASH_2, 501);
        write =
          operation === 'releasing'
            ? treatmentSyncRepository.releaseSyncedSession(tenantA, session.id, next)
            : treatmentSyncRepository.writeSyncedSession(tenantA, target.id, next, completed);
        await vi.waitFor(
          async () => {
            const { rows } = await db.execute(
              sql`select pid from pg_stat_activity where ${pid}::int = any(pg_blocking_pids(pid))`
            );
            expect(rows).toHaveLength(1);
          },
          { timeout: 10_000, interval: 100 }
        );

        // Completing the Visit locks in this order. It must not find the session taken.
        await expect(
          tx
            .select({ id: sessionTable.id })
            .from(sessionTable)
            .where(eq(sessionTable.id, session.id))
            .for('update', { noWait: true })
        ).resolves.toHaveLength(1);
      });

      expect(await write).toBe(operation === 'releasing' ? true : 'updated');
    }
  );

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

    expect(await treatmentSyncRepository.deleteSyncedPlan(tenantA, planId, stamp(2))).toBe(true);
    expect(await readPlan(planId)).toMatchObject({ isDeleted: true, sourceVersion: 2 });
    expect(await treatmentSyncRepository.deleteSyncedPlan(tenantA, planId, stamp(2))).toBe(false);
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
      completionStatus: 'PENDING',
      startedVisitId: null,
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

    await treatmentSyncRepository.writeSyncedSession(tenantA, id, stamp(2, HASH_1, 501), {
      ...completed,
      durationMinutes: null,
    });

    expect(
      await treatmentSyncRepository.writeSyncedSession(
        tenantA,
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
      stamp(1, HASH_1, 501),
      completed
    );

    expect(
      await treatmentSyncRepository.writeSyncedSession(
        tenantA,
        sessions[1].id,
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
      stamp(1, HASH_1, 501),
      completed
    );

    expect(
      await treatmentSyncRepository.writeSyncedSession(
        tenantA,
        sessions[0].id,
        stamp(1, HASH_1, 502),
        completed
      )
    ).toBe('taken');
  });

  it('should let a completed Source session replace a pending one holding its row', async () => {
    const { sessions } = await plan();
    const pending: SyncedSessionValues = {
      ...completed,
      completionStatus: 'PENDING',
      completionSource: null,
      completedAt: null,
    };
    await treatmentSyncRepository.writeSyncedSession(
      tenantA,
      sessions[0].id,
      stamp(1, HASH_1, 501),
      pending
    );

    expect(
      await treatmentSyncRepository.writeSyncedSession(
        tenantA,
        sessions[0].id,
        stamp(1, HASH_1, 502),
        completed,
        501
      )
    ).toBe('updated');
    const [row] = await db.select().from(sessionTable).where(eq(sessionTable.id, sessions[0].id));
    expect(row).toMatchObject({ sourceId: 502, completionStatus: 'COMPLETED' });
    expect(await treatmentSyncRepository.findSessionBySourceId(tenantA, 501)).toBeUndefined();
  });

  it('should not replace a Source session as far along, or one it was not validated against', async () => {
    const { sessions } = await plan();
    await treatmentSyncRepository.writeSyncedSession(
      tenantA,
      sessions[0].id,
      stamp(1, HASH_1, 501),
      completed
    );

    expect(
      await treatmentSyncRepository.writeSyncedSession(
        tenantA,
        sessions[0].id,
        stamp(1, HASH_1, 502),
        completed,
        501
      )
    ).toBe('taken');
    expect(
      await treatmentSyncRepository.writeSyncedSession(
        tenantA,
        sessions[0].id,
        stamp(1, HASH_1, 502),
        completed,
        503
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
      stamp(1, HASH_1, 501),
      started
    );

    expect(
      await treatmentSyncRepository.writeSyncedSession(
        tenantA,
        sessions[1].id,
        stamp(1, HASH_1, 502),
        started
      )
    ).toBe('visit-taken');
    expect(
      await treatmentSyncRepository.writeSyncedSession(
        tenantA,
        sessions[1].id,
        stamp(1, HASH_1, 502),
        {
          ...completed,
          completedVisitId: visitId,
        }
      )
    ).toBe('visit-taken');
    // The session that has the Visit can still change.
    expect(
      await treatmentSyncRepository.writeSyncedSession(
        tenantA,
        sessions[0].id,
        stamp(2, HASH_1, 501),
        {
          ...started,
          startedAt: new Date('2026-12-08T06:00:00.000Z'),
        }
      )
    ).toBe('updated');
  });

  it('should complete a session started in a Visit completed meanwhile, and not start one in a cancelled Visit', async () => {
    const { sessions } = await plan();
    const finishedAt = new Date('2026-12-08T07:00:00.000Z');
    // A Patient has one active Visit at a time, so each is closed before the next opens.
    const completedVisit = await createVisit(tenantA, patientId, 15834);
    await db
      .update(visitTable)
      .set({ status: 'COMPLETED', completedAt: finishedAt })
      .where(eq(visitTable.id, completedVisit));
    const cancelledVisit = await createVisit(tenantA, patientId, 15835);
    await db
      .update(visitTable)
      .set({ status: 'CANCELLED', cancelledAt: finishedAt })
      .where(eq(visitTable.id, cancelledVisit));
    const startIn = (visitId: number) => ({
      ...completed,
      completionStatus: 'PENDING' as const,
      completionSource: null,
      completedAt: null,
      startedVisitId: visitId,
      startedAt: new Date('2026-12-08T06:00:00.000Z'),
    });

    await treatmentSyncRepository.writeSyncedSession(
      tenantA,
      sessions[0].id,
      stamp(1, HASH_1, 501),
      startIn(completedVisit)
    );
    await treatmentSyncRepository.writeSyncedSession(
      tenantA,
      sessions[1].id,
      stamp(1, HASH_1, 502),
      startIn(cancelledVisit)
    );

    const rows = await readSessions(sessions[0].patientTreatmentPlanId);
    expect(rows[0]).toMatchObject({
      completionStatus: 'COMPLETED',
      completionSource: 'VISIT',
      completedVisitId: completedVisit,
      completedAt: finishedAt,
      startedVisitId: null,
    });
    expect(rows[1]).toMatchObject({
      completionStatus: 'PENDING',
      startedVisitId: null,
      sourceId: 502,
    });
  });

  it('should not write to a row whose plan was removed or which was dropped', async () => {
    const { planId, sessions } = await plan();
    await db
      .update(sessionTable)
      .set({ isDeleted: true })
      .where(eq(sessionTable.id, sessions[2].id));

    expect(
      await treatmentSyncRepository.writeSyncedSession(
        tenantA,
        sessions[2].id,
        stamp(1, HASH_1, 503),
        completed
      )
    ).toBe('taken');

    await db.update(planTable).set({ isDeleted: true }).where(eq(planTable.id, planId));
    expect(
      await treatmentSyncRepository.writeSyncedSession(
        tenantA,
        sessions[0].id,
        stamp(1, HASH_1, 501),
        completed
      )
    ).toBe('taken');
  });

  it('should not move a Source session with a change older than the one its row holds', async () => {
    const { sessions } = await plan();
    await treatmentSyncRepository.writeSyncedSession(
      tenantA,
      sessions[0].id,
      stamp(3, HASH_1, 501),
      completed
    );

    expect(
      await treatmentSyncRepository.writeSyncedSession(
        tenantA,
        sessions[1].id,
        stamp(2, HASH_1, 501),
        completed
      )
    ).toBe('stale');

    const rows = await readSessions(sessions[0].patientTreatmentPlanId);
    expect(rows.map((s) => [s.sourceId, s.sourceVersion])).toEqual([
      [501, 3],
      [null, null],
      [null, null],
    ]);
  });

  it('should link Source-completed sessions to their Visit once it arrives, for their Patient only', async () => {
    const { sessions } = await plan();
    await treatmentSyncRepository.writeSyncedSession(
      tenantA,
      sessions[0].id,
      stamp(1, HASH_1, 501),
      {
        ...completed,
        sourceVisitId: 15834,
      }
    );
    await treatmentSyncRepository.writeSyncedSession(
      tenantA,
      sessions[1].id,
      stamp(1, HASH_1, 502),
      {
        ...completed,
        sourceVisitId: 15834,
      }
    );
    const otherPatient = await createPatient(tenantA, 'DH-2002', 4513);
    const otherVisit = await createVisit(tenantA, otherPatient, 15834);

    expect(
      await treatmentSyncRepository.linkSourceVisitSessions(tenantA, 15834, {
        id: otherVisit,
        patientId: otherPatient,
      })
    ).toEqual([]);

    const visitId = await createVisit(tenantA, patientId, 15999);
    // One session of a plan per Visit: the second waits.
    expect(
      await treatmentSyncRepository.linkSourceVisitSessions(tenantA, 15834, {
        id: visitId,
        patientId,
      })
    ).toEqual([501]);

    const rows = await readSessions(sessions[0].patientTreatmentPlanId);
    expect(rows.map((s) => s.completedVisitId)).toEqual([visitId, null, null]);
  });

  it("should find the Source Visits a Patient's unlinked sessions name that the EMR now has", async () => {
    const { sessions } = await plan();
    await treatmentSyncRepository.writeSyncedSession(
      tenantA,
      sessions[0].id,
      stamp(1, HASH_1, 501),
      {
        ...completed,
        sourceVisitId: 15834,
      }
    );
    await treatmentSyncRepository.writeSyncedSession(
      tenantA,
      sessions[1].id,
      stamp(1, HASH_1, 502),
      {
        ...completed,
        sourceVisitId: 15835,
      }
    );

    expect(await treatmentSyncRepository.findUnlinkedSourceVisitIds(tenantA, patientId)).toEqual(
      []
    );

    const visitId = await createVisit(tenantA, patientId, 15834);

    expect(await treatmentSyncRepository.findUnlinkedSourceVisitIds(tenantA, patientId)).toEqual([
      15834,
    ]);
    expect(await treatmentSyncRepository.findUnlinkedSourceVisitIds(tenantB, patientId)).toEqual(
      []
    );

    await treatmentSyncRepository.linkSourceVisitSessions(tenantA, 15834, {
      id: visitId,
      patientId,
    });

    expect(await treatmentSyncRepository.findUnlinkedSourceVisitIds(tenantA, patientId)).toEqual(
      []
    );
  });

  it('should release a removed Source session and record its removal together', async () => {
    const { sessions } = await plan();
    await treatmentSyncRepository.writeSyncedSession(
      tenantA,
      sessions[0].id,
      stamp(1, HASH_1, 501),
      completed
    );

    await treatmentSyncRepository.releaseSyncedSession(
      tenantA,
      sessions[0].id,
      stamp(2, HASH_1, 501)
    );

    expect(await sourceSyncRepository.findRemoval(tenantA, 'treatment-session', 501)).toEqual({
      sourceVersion: 2,
      sourceHash: HASH_1,
    });
  });

  it('should release a removed Source session back to pending, once', async () => {
    const { sessions } = await plan();
    const id = sessions[0].id;
    await treatmentSyncRepository.writeSyncedSession(tenantA, id, stamp(1, HASH_1, 501), completed);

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

    await treatmentSyncRepository.deleteParkedRecord(tenantA, 'treatment', stamp(1), 'upsert');
    expect(
      await db.select().from(parkedTable).where(eq(parkedTable.recordType, 'treatment'))
    ).toHaveLength(1);

    await treatmentSyncRepository.deleteParkedRecord(tenantA, 'treatment', stamp(2), 'upsert');
    const left = await db
      .select()
      .from(parkedTable)
      .where(and(eq(parkedTable.tenantId, tenantA)));
    expect(left.map((row) => row.recordType)).toEqual(['treatment-session']);
  });

  it('should keep a same-version correction parked when an upsert settles, and clear it on a removal', async () => {
    await treatmentSyncRepository.parkRecord(tenantA, { ...parked(2), stamp: stamp(2, HASH_2) });

    // Version 2 with other content was applied: the parked correction is not settled by it.
    await treatmentSyncRepository.deleteParkedRecord(tenantA, 'treatment', stamp(2), 'upsert');
    expect(await db.select().from(parkedTable)).toHaveLength(1);

    await treatmentSyncRepository.deleteParkedRecord(tenantA, 'treatment', stamp(2), 'removal');
    expect(await db.select().from(parkedTable)).toHaveLength(0);
  });

  it('should find the synced treatments of a Patient that have sessions parked for them', async () => {
    await treatmentSyncRepository.createSyncedPlan(tenantA, stamp(1), planValues(patientId));
    const other = await createPatient(tenantA, 'DH-2002', 4513);
    await treatmentSyncRepository.createSyncedPlan(
      tenantA,
      stamp(1, HASH_1, 78),
      planValues(other)
    );
    const waiting = (sourceId: number, treatmentSourceId: number) => ({
      recordType: 'treatment-session' as const,
      stamp: stamp(1, HASH_1, sourceId),
      waitsFor: 'treatment' as const,
      waitsForSourceId: treatmentSourceId,
      mrn: null,
      message: {},
    });
    await treatmentSyncRepository.parkRecord(tenantA, waiting(501, 77));
    await treatmentSyncRepository.parkRecord(tenantA, waiting(502, 77));
    await treatmentSyncRepository.parkRecord(tenantA, waiting(503, 78));
    await treatmentSyncRepository.parkRecord(tenantA, waiting(504, 79));

    expect(
      await treatmentSyncRepository.findTreatmentsWithParkedSessions(tenantA, patientId)
    ).toEqual([77]);
    expect(
      await treatmentSyncRepository.findTreatmentsWithParkedSessions(tenantB, patientId)
    ).toEqual([]);
  });
});
