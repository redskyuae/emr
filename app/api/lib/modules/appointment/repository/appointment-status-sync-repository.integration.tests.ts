import { eq, inArray } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { db } from '@/app/db';
import { appointment as appointmentTable } from '@/app/db/schema/appointment';
import { appointmentStatus as appointmentStatusTable } from '@/app/db/schema/appointment-status';
import { patient as patientTable } from '@/app/db/schema/patient';
import {
  patientTreatmentPlan as planTable,
  patientTreatmentPlanSession as sessionTable,
  patientTreatmentPlanSessionReservation as reservationTable,
} from '@/app/db/schema/patient-treatment-plan';
import { visit as visitTable } from '@/app/db/schema/visit';
import { visitType as visitTypeTable } from '@/app/db/schema/visit-type';
import { patientTreatmentPlanRepository } from '../../patient-treatment-plan/repository/patient-treatment-plan-repository';
import { visitRepository } from '../../visit/repository/visit-repository';
import { waitUntilBlocking } from '@/test/helpers';
import { appointmentStatusSyncRepository } from './appointment-status-sync-repository';

const tenantA = 'tenant-status-sync-a';
const tenantB = 'tenant-status-sync-b';
const YESTERDAY = '2026-12-27';
const TODAY = '2026-12-28';
const CATEGORIES = [
  'SCHEDULED',
  'CONFIRMED',
  'CHECKED_IN',
  'COMPLETED',
  'CANCELLED',
  'NO_SHOW',
] as const;

type Category = (typeof CATEGORIES)[number];

let sequence = 0;

async function createTenant(tenantId: string) {
  const [statuses, [visitType]] = await Promise.all([
    db
      .insert(appointmentStatusTable)
      .values(
        CATEGORIES.map((category, index) => ({
          tenantId,
          category,
          name: category,
          isSystem: true,
          code: `ST${index}`,
        }))
      )
      .returning({ id: appointmentStatusTable.id, category: appointmentStatusTable.category }),
    db
      .insert(visitTypeTable)
      .values({ tenantId, name: 'Procedure', code: 'PROC' })
      .returning({ id: visitTypeTable.id }),
  ]);

  return {
    tenantId,
    visitTypeId: visitType.id,
    statusIds: new Map(statuses.map(({ id, category }) => [category, id])),
  };
}

type Tenant = Awaited<ReturnType<typeof createTenant>>;

async function createPatient({ tenantId }: Tenant) {
  sequence += 1;
  const [patient] = await db
    .insert(patientTable)
    .values({
      tenantId,
      mrn: `MRN-${sequence}`,
      firstName: 'Asha',
      lastName: 'Nair',
      phone: '0500000000',
    })
    .returning({ id: patientTable.id });

  return patient.id;
}

async function createVisit(
  tenant: Tenant,
  patientId: number,
  overrides: Partial<typeof visitTable.$inferInsert> = {}
) {
  sequence += 1;
  const [visit] = await db
    .insert(visitTable)
    .values({
      patientId,
      tenantId: tenant.tenantId,
      visitDate: YESTERDAY,
      status: 'IN_CONSULTATION',
      queueToken: sequence,
      visitNumber: `VST-${sequence}`,
      visitTypeId: tenant.visitTypeId,
      ...overrides,
    })
    .returning({ id: visitTable.id });

  return visit.id;
}

/** A Patient with a two-Session plan whose first Session a Procedure Appointment booked. */
async function bookSession(
  tenant: Tenant,
  { slotDate = YESTERDAY, category = 'SCHEDULED' as Category, reserve = true } = {}
) {
  const { tenantId, statusIds } = tenant;
  const patientId = await createPatient(tenant);
  const [plan] = await db
    .insert(planTable)
    .values({
      tenantId,
      patientId,
      totalSessions: 2,
      treatmentCode: 'ABHY',
      treatmentName: 'Abhyanga',
      sessionStructure: 'REPEATABLE',
    })
    .returning({ id: planTable.id });
  const [first, second] = await db
    .insert(sessionTable)
    .values(
      [1, 2].map((sessionNumber) => ({
        tenantId,
        sessionNumber,
        procedure: 'Abhyanga',
        patientTreatmentPlanId: plan.id,
      }))
    )
    .returning({ id: sessionTable.id });
  sequence += 1;
  const [appointment] = await db
    .insert(appointmentTable)
    .values({
      tenantId,
      slotDate,
      patientId,
      endTime: '10:00',
      startTime: '09:00',
      bookingPath: 'PROCEDURE',
      bookingNumber: `APT-${sequence}`,
      patientTreatmentPlanId: plan.id,
      patientTreatmentPlanSessionId: first.id,
      appointmentStatusId: statusIds.get(category)!,
    })
    .returning({ id: appointmentTable.id });

  if (reserve) {
    await db.insert(reservationTable).values({
      tenantId,
      appointmentId: appointment.id,
      patientTreatmentPlanSessionId: first.id,
    });
  }

  return {
    patientId,
    planId: plan.id,
    sessionId: first.id,
    otherSessionId: second.id,
    appointmentId: appointment.id,
  };
}

/** An Appointment with no Session, as every Consultation and older Procedure is. */
async function bookWithoutSession(tenant: Tenant, slotDate = YESTERDAY) {
  const patientId = await createPatient(tenant);
  sequence += 1;
  const [appointment] = await db
    .insert(appointmentTable)
    .values({
      slotDate,
      patientId,
      tenantId: tenant.tenantId,
      endTime: '10:00',
      startTime: '09:00',
      bookingPath: 'PROCEDURE',
      bookingNumber: `APT-${sequence}`,
      appointmentStatusId: tenant.statusIds.get('SCHEDULED')!,
    })
    .returning({ id: appointmentTable.id });

  return { patientId, appointmentId: appointment.id };
}

function complete(sessionId: number, visitId: number) {
  return db
    .update(sessionTable)
    .set({
      completedVisitId: visitId,
      completionSource: 'VISIT',
      completionStatus: 'COMPLETED',
      completedAt: new Date('2026-12-27T06:00:00Z'),
    })
    .where(eq(sessionTable.id, sessionId));
}

async function statusesOf(...appointmentIds: number[]) {
  const rows = await db
    .select({ id: appointmentTable.id, category: appointmentStatusTable.category })
    .from(appointmentTable)
    .innerJoin(
      appointmentStatusTable,
      eq(appointmentStatusTable.id, appointmentTable.appointmentStatusId)
    )
    .where(inArray(appointmentTable.id, appointmentIds));

  return appointmentIds.map((id) => rows.find((row) => row.id === id)?.category);
}

async function isReserved(appointmentId: number) {
  const rows = await db
    .select({ isDeleted: reservationTable.isDeleted })
    .from(reservationTable)
    .where(eq(reservationTable.appointmentId, appointmentId));

  return rows.some(({ isDeleted }) => !isDeleted);
}

function sync(sessionId: number, tenantId = tenantA) {
  return db.transaction((tx) =>
    appointmentStatusSyncRepository.syncAppointmentsForSessions([sessionId], tenantId, tx)
  );
}

let tenant: Tenant;

beforeEach(async () => {
  sequence = 0;
  tenant = await createTenant(tenantA);
});

describe('Procedure Appointments following their Session', () => {
  it('should follow a Session started in a walk-in Visit until the Visit completes', async () => {
    const booked = await bookSession(tenant);
    const visitId = await createVisit(tenant, booked.patientId);
    await patientTreatmentPlanRepository.startSession({
      visitId,
      tenantId: tenantA,
      patientId: booked.patientId,
      patientTreatmentPlanId: booked.planId,
      patientTreatmentPlanSessionId: booked.sessionId,
    });
    expect(await statusesOf(booked.appointmentId)).toEqual(['CHECKED_IN']);

    await visitRepository.completeVisit(visitId, tenantA);
    expect(await statusesOf(booked.appointmentId)).toEqual(['COMPLETED']);
  });

  it('should return the Appointment to Scheduled when the walk-in Visit is cancelled', async () => {
    const booked = await bookSession(tenant);
    const visitId = await createVisit(tenant, booked.patientId);
    await patientTreatmentPlanRepository.startSession({
      visitId,
      tenantId: tenantA,
      patientId: booked.patientId,
      patientTreatmentPlanId: booked.planId,
      patientTreatmentPlanSessionId: booked.sessionId,
    });

    await visitRepository.cancelVisit(visitId, tenantA, 'Patient left before treatment.');

    expect(await statusesOf(booked.appointmentId)).toEqual(['SCHEDULED']);
    expect(await isReserved(booked.appointmentId)).toBe(true);
  });

  it('should return a Completed Appointment to Checked In when its Session is started again', async () => {
    const booked = await bookSession(tenant, { category: 'COMPLETED' });
    await db
      .update(sessionTable)
      .set({
        startedAt: new Date('2026-12-27T05:00:00Z'),
        startedVisitId: await createVisit(tenant, booked.patientId),
      })
      .where(eq(sessionTable.id, booked.sessionId));

    await sync(booked.sessionId);

    expect(await statusesOf(booked.appointmentId)).toEqual(['CHECKED_IN']);
  });

  it('should take back a No Show when another Session of its plan was delivered that day', async () => {
    const attended = await bookSession(tenant, { category: 'NO_SHOW', reserve: false });
    const anotherDay = await bookSession(tenant, { category: 'NO_SHOW', reserve: false });
    await complete(attended.otherSessionId, await createVisit(tenant, attended.patientId));
    await complete(
      anotherDay.otherSessionId,
      await createVisit(tenant, anotherDay.patientId, { visitDate: TODAY })
    );

    await sync(attended.otherSessionId);
    await sync(anotherDay.otherSessionId);

    expect(await statusesOf(attended.appointmentId, anotherDay.appointmentId)).toEqual([
      'SCHEDULED',
      'NO_SHOW',
    ]);
    expect(await isReserved(attended.appointmentId)).toBe(true);
    expect(await isReserved(anotherDay.appointmentId)).toBe(false);
    expect(await appointmentStatusSyncRepository.settleAppointments(tenantA, TODAY)).toMatchObject({
      noShows: 0,
    });
  });

  it.each(['cancelVisit', 'completeVisit', 'deleteVisit'] as const)(
    "should wait for the plan's other Appointments before locking the Visit's own on %s",
    async (operation) => {
      const first = await bookSession(tenant);
      const [own] = await db
        .insert(appointmentTable)
        .values({
          tenantId: tenantA,
          slotDate: YESTERDAY,
          endTime: '12:00',
          startTime: '11:00',
          bookingPath: 'PROCEDURE',
          bookingNumber: 'APT-OWN',
          patientId: first.patientId,
          patientTreatmentPlanId: first.planId,
          patientTreatmentPlanSessionId: first.otherSessionId,
          appointmentStatusId: tenant.statusIds.get('CHECKED_IN')!,
        })
        .returning({ id: appointmentTable.id });
      const visitId = await createVisit(tenant, first.patientId, { appointmentId: own.id });
      await db
        .update(sessionTable)
        .set({ startedVisitId: visitId, startedAt: new Date('2026-12-27T05:00:00Z') })
        .where(eq(sessionTable.id, first.otherSessionId));

      let write: Promise<{ outcome: string }> | undefined;
      await db.transaction(async (tx) => {
        const lock = (id: number, config?: { noWait: true }) =>
          tx
            .select({ id: appointmentTable.id })
            .from(appointmentTable)
            .where(eq(appointmentTable.id, id))
            .for('update', config);
        await lock(first.appointmentId);
        write =
          operation === 'cancelVisit'
            ? visitRepository.cancelVisit(visitId, tenantA, 'Patient left.')
            : visitRepository[operation](visitId, tenantA);
        await waitUntilBlocking(tx);

        // Treatment Sync locks the plan's Appointments in id order, so it takes this one next.
        await expect(lock(own.id, { noWait: true })).resolves.toHaveLength(1);
      });

      expect((await write)?.outcome).toBe(operation === 'deleteVisit' ? 'deleted' : 'updated');
      expect(await statusesOf(own.id)).toEqual([
        operation === 'completeVisit' ? 'COMPLETED' : 'SCHEDULED',
      ]);
    }
  );

  it('should leave an Appointment with its own Visit, a cancelled one and another Tenant alone', async () => {
    const own = await bookSession(tenant, { category: 'CHECKED_IN' });
    await createVisit(tenant, own.patientId, { appointmentId: own.appointmentId });
    const cancelled = await bookSession(tenant, { category: 'CANCELLED', reserve: false });
    const foreign = await bookSession(tenant);

    for (const { patientId, sessionId } of [own, cancelled, foreign]) {
      await complete(sessionId, await createVisit(tenant, patientId, { status: 'COMPLETED' }));
    }
    await sync(own.sessionId);
    await sync(cancelled.sessionId);
    await sync(foreign.sessionId, tenantB);

    expect(
      await statusesOf(own.appointmentId, cancelled.appointmentId, foreign.appointmentId)
    ).toEqual(['CHECKED_IN', 'CANCELLED', 'SCHEDULED']);
  });

  it('should take back a No Show only for a Session delivered that day and not booked again', async () => {
    const attended = await bookSession(tenant, { category: 'NO_SHOW', reserve: false });
    const anotherDay = await bookSession(tenant, { category: 'NO_SHOW', reserve: false });
    const rebooked = await bookSession(tenant, { category: 'NO_SHOW', reserve: false });
    const [next] = await db
      .insert(appointmentTable)
      .values({
        slotDate: TODAY,
        tenantId: tenantA,
        endTime: '10:00',
        startTime: '09:00',
        bookingNumber: 'APT-NEXT',
        bookingPath: 'PROCEDURE',
        patientId: rebooked.patientId,
        patientTreatmentPlanId: rebooked.planId,
        patientTreatmentPlanSessionId: rebooked.sessionId,
        appointmentStatusId: tenant.statusIds.get('CONFIRMED')!,
      })
      .returning({ id: appointmentTable.id });
    await db.insert(reservationTable).values({
      tenantId: tenantA,
      appointmentId: next.id,
      patientTreatmentPlanSessionId: rebooked.sessionId,
    });
    await complete(attended.sessionId, await createVisit(tenant, attended.patientId));
    await complete(
      anotherDay.sessionId,
      await createVisit(tenant, anotherDay.patientId, { visitDate: TODAY })
    );
    await complete(rebooked.sessionId, await createVisit(tenant, rebooked.patientId));

    for (const { sessionId } of [attended, anotherDay, rebooked]) await sync(sessionId);

    expect(
      await statusesOf(
        attended.appointmentId,
        anotherDay.appointmentId,
        rebooked.appointmentId,
        next.id
      )
    ).toEqual(['COMPLETED', 'NO_SHOW', 'NO_SHOW', 'COMPLETED']);
    expect(await isReserved(attended.appointmentId)).toBe(true);
  });
});

describe('settleAppointments', () => {
  it('should mark missed Procedure Appointments No Show and catch the others up', async () => {
    const missed = await bookSession(tenant);
    const cameForSomethingElse = await bookSession(tenant, { category: 'CONFIRMED' });
    await createVisit(tenant, cameForSomethingElse.patientId);
    const today = await bookSession(tenant, { slotDate: TODAY });
    const delivered = await bookSession(tenant);
    await complete(delivered.sessionId, await createVisit(tenant, delivered.patientId));
    const started = await bookSession(tenant);
    await db
      .update(sessionTable)
      .set({
        startedAt: new Date('2026-12-27T05:00:00Z'),
        startedVisitId: await createVisit(tenant, started.patientId),
      })
      .where(eq(sessionTable.id, started.sessionId));
    const otherNumber = await bookSession(tenant);
    await complete(otherNumber.otherSessionId, await createVisit(tenant, otherNumber.patientId));
    const cancelled = await bookSession(tenant, { category: 'CANCELLED', reserve: false });

    const result = await appointmentStatusSyncRepository.settleAppointments(tenantA, TODAY);

    expect(result).toEqual({ noShows: 2, checkedIn: 1, completed: 1 });
    expect(
      await statusesOf(
        missed.appointmentId,
        cameForSomethingElse.appointmentId,
        today.appointmentId,
        delivered.appointmentId,
        started.appointmentId,
        otherNumber.appointmentId,
        cancelled.appointmentId
      )
    ).toEqual([
      'NO_SHOW',
      'NO_SHOW',
      'SCHEDULED',
      'COMPLETED',
      'CHECKED_IN',
      'SCHEDULED',
      'CANCELLED',
    ]);
    expect(await isReserved(missed.appointmentId)).toBe(false);
    expect(await isReserved(today.appointmentId)).toBe(true);
    expect(await appointmentStatusSyncRepository.settleAppointments(tenantA, TODAY)).toEqual({
      noShows: 0,
      checkedIn: 0,
      completed: 0,
    });
  });

  it('should mark an Appointment without a Session No Show only when the Patient had no Visit that day', async () => {
    const missed = await bookWithoutSession(tenant);
    const walkedIn = await bookWithoutSession(tenant);
    await createVisit(tenant, walkedIn.patientId, { status: 'COMPLETED' });
    const visitCancelled = await bookWithoutSession(tenant);
    await createVisit(tenant, visitCancelled.patientId, { status: 'CANCELLED' });
    const later = await bookWithoutSession(tenant, '2026-12-30');
    const foreign = await bookWithoutSession(await createTenant(tenantB));

    const result = await appointmentStatusSyncRepository.settleAppointments(tenantA, TODAY);

    expect(result).toMatchObject({ noShows: 2 });
    expect(
      await statusesOf(
        missed.appointmentId,
        walkedIn.appointmentId,
        visitCancelled.appointmentId,
        later.appointmentId,
        foreign.appointmentId
      )
    ).toEqual(['NO_SHOW', 'SCHEDULED', 'NO_SHOW', 'SCHEDULED', 'SCHEDULED']);
  });

  it('should change nothing for a Tenant without a System No Show status', async () => {
    const missed = await bookSession(tenant);
    await db
      .update(appointmentStatusTable)
      .set({ isDeleted: true })
      .where(eq(appointmentStatusTable.id, tenant.statusIds.get('NO_SHOW')!));

    await appointmentStatusSyncRepository.settleAppointments(tenantA, TODAY);

    expect(await statusesOf(missed.appointmentId)).toEqual(['SCHEDULED']);
    expect(await isReserved(missed.appointmentId)).toBe(true);
  });
});
