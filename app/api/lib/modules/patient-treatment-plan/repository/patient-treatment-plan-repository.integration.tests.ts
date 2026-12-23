import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { db } from '@/app/db';
import { appointment as appointmentTable } from '@/app/db/schema/appointment';
import { appointmentStatus as appointmentStatusTable } from '@/app/db/schema/appointment-status';
import { organization, user } from '@/app/db/schema/auth';
import { doctor as doctorTable } from '@/app/db/schema/doctor';
import { patient as patientTable } from '@/app/db/schema/patient';
import {
  patientTreatmentPlan as planTable,
  patientTreatmentPlanSession as sessionTable,
  patientTreatmentPlanSessionReservation as reservationTable,
} from '@/app/db/schema/patient-treatment-plan';
import { specialty as specialtyTable } from '@/app/db/schema/specialty';
import {
  treatment as treatmentTable,
  treatmentSession as templateTable,
} from '@/app/db/schema/treatment';
import { visit as visitTable } from '@/app/db/schema/visit';
import { visitType as visitTypeTable } from '@/app/db/schema/visit-type';
import { patientTreatmentPlanRepository } from './patient-treatment-plan-repository';

const tenantA = 'tenant-plan-read-a';
const tenantB = 'tenant-plan-read-b';

async function createPatient(tenantId: string, mrn: string) {
  const [patient] = await db
    .insert(patientTable)
    .values({ tenantId, mrn, firstName: 'Plan', lastName: 'Patient', phone: '0500000000' })
    .returning();

  return patient;
}

async function createTreatment(
  tenantId: string,
  sessionStructure: 'REPEATABLE' | 'SEQUENCED',
  code: string
) {
  const [treatment] = await db
    .insert(treatmentTable)
    .values({
      tenantId,
      code,
      sessionStructure,
      name: `${code} master name`,
      legacySourceIdentity: `${code}_source`,
      legacySourceSystem: 'TEST',
    })
    .returning();

  return treatment;
}

async function createTemplate(
  tenantId: string,
  treatmentId: number,
  sessionNumber: number,
  overrides: Partial<typeof templateTable.$inferInsert> = {}
) {
  const [template] = await db
    .insert(templateTable)
    .values({
      tenantId,
      treatmentId,
      sessionNumber,
      label: `Template ${sessionNumber}`,
      procedure: `Procedure ${sessionNumber}`,
      durationMinutes: 45,
      setupMinutes: 5,
      cleaningMinutes: 10,
      preparation: 'Prepare',
      warning: 'Caution',
      equipment: 'Table',
      roomType: 'Therapy room',
      therapistSkill: 'Therapy',
      ...overrides,
    })
    .returning();

  return template;
}

async function createPlan(
  tenantId: string,
  patientId: number,
  treatmentId: number | null,
  totalSessions: number,
  overrides: Partial<typeof planTable.$inferInsert> = {}
) {
  const [plan] = await db
    .insert(planTable)
    .values({
      tenantId,
      patientId,
      treatmentId,
      totalSessions,
      treatmentName: 'Assigned snapshot name',
      treatmentCode: 'SNAP-1',
      treatmentSourceIdentity: 'SNAP-1_source',
      sessionStructure: 'REPEATABLE',
      ...overrides,
    })
    .returning();

  return plan;
}

async function createPlanSession(
  tenantId: string,
  patientTreatmentPlanId: number,
  sessionNumber: number,
  overrides: Partial<typeof sessionTable.$inferInsert> = {}
) {
  const [session] = await db
    .insert(sessionTable)
    .values({
      tenantId,
      patientTreatmentPlanId,
      sessionNumber,
      label: `Snapshot ${sessionNumber}`,
      procedure: `Snapshot procedure ${sessionNumber}`,
      durationMinutes: null,
      setupMinutes: null,
      cleaningMinutes: null,
      preparation: null,
      warning: null,
      equipment: null,
      roomType: null,
      therapistSkill: null,
      legacyConductionNote: null,
      ...overrides,
    })
    .returning();

  return session;
}

async function createAppointment(
  tenantId: string,
  patientId: number,
  bookingNumber: string,
  planId?: number,
  sessionId?: number
) {
  const [status] = await db
    .insert(appointmentStatusTable)
    .values({
      tenantId,
      name: `Scheduled ${bookingNumber}`,
      code: `S${bookingNumber}`,
      category: 'SCHEDULED',
    })
    .returning();
  const [appointment] = await db
    .insert(appointmentTable)
    .values({
      tenantId,
      patientId,
      bookingNumber,
      bookingPath: 'PROCEDURE',
      appointmentStatusId: status.id,
      patientTreatmentPlanId: planId,
      patientTreatmentPlanSessionId: sessionId,
      slotDate: '2026-10-01',
      startTime: '09:00',
      endTime: '10:00',
    })
    .returning();

  return appointment;
}

describe('Patient Treatment Plan repository', () => {
  it('assigns a Tenant Treatment to a Patient and snapshots its Sessions', async () => {
    const patient = await createPatient(tenantA, 'MRN-A');
    const treatment = await createTreatment(tenantA, 'REPEATABLE', 'MASTER-R');
    await createTemplate(tenantA, treatment.id, 1);

    const assigned = await patientTreatmentPlanRepository.assignTreatmentToPatient({
      tenantId: tenantA,
      patientId: patient.id,
      treatmentId: treatment.id,
      totalSessions: 3,
    });

    expect(assigned).toMatchObject({
      patientId: patient.id,
      treatmentId: treatment.id,
      totalSessions: 3,
      status: 'PENDING',
    });
    expect(assigned?.sessions.map((session) => session.sessionNumber)).toEqual([1, 2, 3]);
    await expect(
      patientTreatmentPlanRepository.getCurrentByPatientId(patient.id, tenantB)
    ).resolves.toEqual([]);
  });

  it('should record the Visit a plan is assigned in and return it with the plan', async () => {
    const patient = await createPatient(tenantA, 'MRN-A');
    const treatment = await createTreatment(tenantA, 'REPEATABLE', 'MASTER-R');
    await createTemplate(tenantA, treatment.id, 1);
    const visit = await createVisit(tenantA, patient.id, 'V-1');

    const assigned = await patientTreatmentPlanRepository.assignTreatmentToPatient({
      tenantId: tenantA,
      patientId: patient.id,
      treatmentId: treatment.id,
      totalSessions: 2,
      visitId: visit.id,
    });
    const outside = await patientTreatmentPlanRepository.assignTreatmentToPatient({
      tenantId: tenantA,
      patientId: patient.id,
      treatmentId: treatment.id,
      totalSessions: 2,
    });

    expect(assigned).toMatchObject({ assignedVisitId: visit.id });
    expect(outside).toMatchObject({ assignedVisitId: null });
    expect(
      (await patientTreatmentPlanRepository.getCurrentByPatientId(patient.id, tenantA)).map(
        (plan) => plan.assignedVisitId
      )
    ).toEqual(expect.arrayContaining([visit.id, null]));
  });

  it('should return only current Tenant-scoped Plans with derived progress and snapshot availability', async () => {
    const patient = await createPatient(tenantA, 'MRN-A');
    const otherPatient = await createPatient(tenantA, 'MRN-B');
    const otherTenantPatient = await createPatient(tenantB, 'MRN-A');
    const treatment = await createTreatment(tenantA, 'REPEATABLE', 'MASTER-A');

    const pendingPlan = await createPlan(tenantA, patient.id, treatment.id, 2);
    const pendingSecond = await createPlanSession(tenantA, pendingPlan.id, 2);
    const pendingFirst = await createPlanSession(tenantA, pendingPlan.id, 1);
    const releasedAppointment = await createAppointment(
      tenantA,
      patient.id,
      'APT-REL',
      pendingPlan.id,
      pendingSecond.id
    );
    await db.insert(reservationTable).values({
      tenantId: tenantA,
      appointmentId: releasedAppointment.id,
      patientTreatmentPlanSessionId: pendingSecond.id,
      isDeleted: true,
      deletedOn: new Date('2026-09-01T00:00:00Z'),
    });

    const inProgressPlan = await createPlan(tenantA, patient.id, treatment.id, 3, {
      treatmentName: 'Historical snapshot name',
    });
    const reservedSession = await createPlanSession(tenantA, inProgressPlan.id, 3);
    const completedSession = await createPlanSession(tenantA, inProgressPlan.id, 1, {
      completionStatus: 'COMPLETED',
      completionSource: 'LEGACY_IMPORT',
    });
    await createPlanSession(tenantA, inProgressPlan.id, 2);
    const completedAppointment = await createAppointment(
      tenantA,
      patient.id,
      'APT-CMP',
      inProgressPlan.id,
      completedSession.id
    );
    await db.insert(reservationTable).values({
      tenantId: tenantA,
      appointmentId: completedAppointment.id,
      patientTreatmentPlanSessionId: completedSession.id,
    });
    const activeAppointment = await createAppointment(
      tenantA,
      patient.id,
      'APT-ACT',
      inProgressPlan.id,
      reservedSession.id
    );
    await db.insert(reservationTable).values({
      tenantId: tenantA,
      appointmentId: activeAppointment.id,
      patientTreatmentPlanSessionId: reservedSession.id,
    });

    const completedPlan = await createPlan(tenantA, patient.id, treatment.id, 1);
    await createPlanSession(tenantA, completedPlan.id, 1, {
      completionStatus: 'COMPLETED',
      completionSource: 'LEGACY_IMPORT',
    });
    const stoppedPlan = await createPlan(tenantA, patient.id, treatment.id, 1, {
      statusOverride: 'STOPPED',
    });
    await createPlanSession(tenantA, stoppedPlan.id, 1);
    const anotherPatientPlan = await createPlan(tenantA, otherPatient.id, treatment.id, 1);
    await createPlanSession(tenantA, anotherPatientPlan.id, 1);
    const otherTenantTreatment = await createTreatment(tenantB, 'REPEATABLE', 'MASTER-B');
    const otherTenantPlan = await createPlan(
      tenantB,
      otherTenantPatient.id,
      otherTenantTreatment.id,
      1
    );
    await createPlanSession(tenantB, otherTenantPlan.id, 1);

    await db
      .update(treatmentTable)
      .set({ name: 'Changed master name' })
      .where(eq(treatmentTable.id, treatment.id));

    const result = await patientTreatmentPlanRepository.getCurrentByPatientId(patient.id, tenantA);

    expect(result).toHaveLength(2);
    expect(result).toEqual([
      expect.objectContaining({
        id: pendingPlan.id,
        status: 'PENDING',
        totalSessions: 2,
        completedSessions: 0,
        treatmentName: 'Assigned snapshot name',
        sessions: [
          expect.objectContaining({
            id: pendingFirst.id,
            sessionNumber: 1,
            isReserved: false,
            isBookable: true,
            unavailableReason: null,
            durationMinutes: null,
            legacyConductionNote: null,
          }),
          expect.objectContaining({
            id: pendingSecond.id,
            sessionNumber: 2,
            isReserved: false,
            isBookable: true,
            unavailableReason: null,
          }),
        ],
      }),
      expect.objectContaining({
        id: inProgressPlan.id,
        status: 'IN_PROGRESS',
        totalSessions: 3,
        completedSessions: 1,
        treatmentName: 'Historical snapshot name',
        sessions: [
          expect.objectContaining({
            id: completedSession.id,
            sessionNumber: 1,
            isReserved: true,
            isBookable: false,
            unavailableReason: 'COMPLETED',
          }),
          expect.objectContaining({ sessionNumber: 2, isBookable: true }),
          expect.objectContaining({
            id: reservedSession.id,
            sessionNumber: 3,
            isReserved: true,
            isBookable: false,
            unavailableReason: 'RESERVED',
            reservedAppointment: {
              bookingNumber: 'APT-ACT',
              slotDate: '2026-10-01',
              startTime: '09:00',
              endTime: '10:00',
            },
          }),
        ],
      }),
    ]);

    const allPlans = await patientTreatmentPlanRepository.getAllByPatientId(patient.id, tenantA);
    expect(allPlans.map((plan) => plan.status)).toEqual([
      'PENDING',
      'IN_PROGRESS',
      'COMPLETED',
      'STOPPED',
    ]);
    await expect(
      patientTreatmentPlanRepository.getAllByPatientId(patient.id, tenantB)
    ).resolves.toEqual([]);
  });

  it('should lock and return only a current Session belonging to the requested Patient, Plan, and Tenant', async () => {
    const patient = await createPatient(tenantA, 'MRN-A');
    const otherPatient = await createPatient(tenantA, 'MRN-B');
    const treatment = await createTreatment(tenantA, 'REPEATABLE', 'MASTER-A');
    const plan = await createPlan(tenantA, patient.id, treatment.id, 2);
    const session = await createPlanSession(tenantA, plan.id, 1, {
      treatmentSessionId: (await createTemplate(tenantA, treatment.id, 1)).id,
    });
    const anotherPlan = await createPlan(tenantA, patient.id, treatment.id, 1);
    const anotherSession = await createPlanSession(tenantA, anotherPlan.id, 1);

    await db.transaction(async (tx) => {
      await expect(
        patientTreatmentPlanRepository.getPlanSessionForBooking(
          plan.id,
          session.id,
          patient.id,
          tenantA,
          tx
        )
      ).resolves.toMatchObject({
        patientTreatmentPlanId: plan.id,
        patientTreatmentPlanSessionId: session.id,
        treatmentId: treatment.id,
        sessionNumber: 1,
      });
      await expect(
        patientTreatmentPlanRepository.getPlanSessionForBooking(
          plan.id,
          session.id,
          otherPatient.id,
          tenantA,
          tx
        )
      ).resolves.toBeUndefined();
      await expect(
        patientTreatmentPlanRepository.getPlanSessionForBooking(
          plan.id,
          anotherSession.id,
          patient.id,
          tenantA,
          tx
        )
      ).resolves.toBeUndefined();
      await expect(
        patientTreatmentPlanRepository.getPlanSessionForBooking(
          plan.id,
          session.id,
          patient.id,
          tenantB,
          tx
        )
      ).resolves.toBeUndefined();
    });
  });

  it('should reject completed, stopped, reserved, and soft-deleted selections from booking context', async () => {
    const patient = await createPatient(tenantA, 'MRN-A');
    const treatment = await createTreatment(tenantA, 'REPEATABLE', 'MASTER-A');
    const completedPlan = await createPlan(tenantA, patient.id, treatment.id, 1);
    const completed = await createPlanSession(tenantA, completedPlan.id, 1, {
      completionStatus: 'COMPLETED',
      completionSource: 'LEGACY_IMPORT',
    });
    const stoppedPlan = await createPlan(tenantA, patient.id, treatment.id, 1, {
      statusOverride: 'STOPPED',
    });
    const stopped = await createPlanSession(tenantA, stoppedPlan.id, 1);
    const reservedPlan = await createPlan(tenantA, patient.id, treatment.id, 1);
    const reserved = await createPlanSession(tenantA, reservedPlan.id, 1);
    const deletedPlan = await createPlan(tenantA, patient.id, treatment.id, 1);
    const sessionOnDeletedPlan = await createPlanSession(tenantA, deletedPlan.id, 1);
    const activePlan = await createPlan(tenantA, patient.id, treatment.id, 1);
    const deletedSession = await createPlanSession(tenantA, activePlan.id, 1);
    const deletedOn = new Date('2026-09-16T08:00:00Z');
    await db
      .update(planTable)
      .set({ isDeleted: true, deletedOn })
      .where(eq(planTable.id, deletedPlan.id));
    await db
      .update(sessionTable)
      .set({ isDeleted: true, deletedOn })
      .where(eq(sessionTable.id, deletedSession.id));
    const appointment = await createAppointment(
      tenantA,
      patient.id,
      'APT-ACT',
      reservedPlan.id,
      reserved.id
    );
    await db.insert(reservationTable).values({
      tenantId: tenantA,
      appointmentId: appointment.id,
      patientTreatmentPlanSessionId: reserved.id,
    });

    await db.transaction(async (tx) => {
      for (const [planId, sessionId] of [
        [completedPlan.id, completed.id],
        [stoppedPlan.id, stopped.id],
        [reservedPlan.id, reserved.id],
        [deletedPlan.id, sessionOnDeletedPlan.id],
        [activePlan.id, deletedSession.id],
      ]) {
        await expect(
          patientTreatmentPlanRepository.getPlanSessionForBooking(
            planId,
            sessionId,
            patient.id,
            tenantA,
            tx
          )
        ).resolves.toBeUndefined();
      }
    });
  });

  it('should create Repeatable and Sequenced Plans from immutable Treatment snapshots in the caller transaction', async () => {
    const patient = await createPatient(tenantA, 'MRN-A');
    const repeatable = await createTreatment(tenantA, 'REPEATABLE', 'MASTER-R');
    const repeatedTemplate = await createTemplate(tenantA, repeatable.id, 1, {
      durationMinutes: null,
      setupMinutes: null,
      cleaningMinutes: null,
    });
    const sequenced = await createTreatment(tenantA, 'SEQUENCED', 'MASTER-S');
    const secondTemplate = await createTemplate(tenantA, sequenced.id, 2);
    const firstTemplate = await createTemplate(tenantA, sequenced.id, 1);

    const [repeatableCreated, sequencedCreated] = await db.transaction(async (tx) => {
      const createdRepeatable = await patientTreatmentPlanRepository.createPlanFromTreatment(
        {
          tenantId: tenantA,
          patientId: patient.id,
          treatmentId: repeatable.id,
          totalSessions: 20,
        },
        tx
      );
      const createdSequenced = await patientTreatmentPlanRepository.createPlanFromTreatment(
        {
          tenantId: tenantA,
          patientId: patient.id,
          treatmentId: sequenced.id,
          additionalSessions: 2,
        },
        tx
      );
      return [createdRepeatable, createdSequenced];
    });

    expect(repeatableCreated).toMatchObject({
      patientTreatmentPlanId: expect.any(Number),
      totalSessions: 20,
    });
    expect(repeatableCreated.sessions).toHaveLength(20);
    expect(repeatableCreated.sessions[0]).toMatchObject({
      sessionNumber: 1,
      treatmentSessionId: repeatedTemplate.id,
      durationMinutes: null,
    });
    expect(repeatableCreated.sessions[19]).toMatchObject({
      sessionNumber: 20,
      treatmentSessionId: repeatedTemplate.id,
    });
    expect(sequencedCreated).toMatchObject({
      totalSessions: 4,
      sessions: [
        expect.objectContaining({ sessionNumber: 1, treatmentSessionId: firstTemplate.id }),
        expect.objectContaining({ sessionNumber: 2, treatmentSessionId: secondTemplate.id }),
        expect.objectContaining({
          sessionNumber: 3,
          treatmentSessionId: secondTemplate.id,
          procedure: 'Procedure 2',
        }),
        expect.objectContaining({
          sessionNumber: 4,
          treatmentSessionId: secondTemplate.id,
          procedure: 'Procedure 2',
        }),
      ],
    });

    await db
      .update(treatmentTable)
      .set({ name: 'Changed after assignment' })
      .where(eq(treatmentTable.id, repeatable.id));
    await db
      .update(templateTable)
      .set({ label: 'Changed after assignment' })
      .where(eq(templateTable.id, repeatedTemplate.id));
    const [savedPlan] = await db
      .select()
      .from(planTable)
      .where(eq(planTable.id, repeatableCreated.patientTreatmentPlanId));
    const [savedSession] = await db
      .select()
      .from(sessionTable)
      .where(eq(sessionTable.id, repeatableCreated.sessions[0].patientTreatmentPlanSessionId));
    expect(savedPlan.treatmentName).toBe('MASTER-R master name');
    expect(savedSession.label).toBe('Template 1');
  });

  it('should append numbered Sessions from the assigned Repeatable Plan snapshot', async () => {
    const patient = await createPatient(tenantA, 'MRN-ADD');
    const treatment = await createTreatment(tenantA, 'REPEATABLE', 'MASTER-ADD');
    const template = await createTemplate(tenantA, treatment.id, 1);
    const plan = await createPlan(tenantA, patient.id, treatment.id, 2);
    await createPlanSession(tenantA, plan.id, 1, {
      treatmentSessionId: template.id,
      label: 'Assigned snapshot',
      procedure: 'Assigned procedure',
      durationMinutes: 55,
    });
    await createPlanSession(tenantA, plan.id, 2, {
      treatmentSessionId: template.id,
      label: 'Assigned snapshot',
      procedure: 'Assigned procedure',
      durationMinutes: 55,
    });

    const updated = await patientTreatmentPlanRepository.addSessionsToPlan({
      tenantId: tenantA,
      patientId: patient.id,
      patientTreatmentPlanId: plan.id,
      sessions: 2,
    });

    expect(updated).toMatchObject({ id: plan.id, totalSessions: 4, status: 'PENDING' });
    expect(updated?.sessions).toHaveLength(4);
    expect(updated?.sessions.map((session) => session.sessionNumber)).toEqual([1, 2, 3, 4]);
    expect(updated?.sessions.slice(2)).toEqual([
      expect.objectContaining({
        treatmentSessionId: template.id,
        label: 'Assigned snapshot',
        procedure: 'Assigned procedure',
        durationMinutes: 55,
      }),
      expect.objectContaining({
        treatmentSessionId: template.id,
        label: 'Assigned snapshot',
        procedure: 'Assigned procedure',
        durationMinutes: 55,
      }),
    ]);
  });

  it('should not append Sessions across Tenants', async () => {
    const patient = await createPatient(tenantA, 'MRN-ADD-GUARD');
    const treatment = await createTreatment(tenantA, 'REPEATABLE', 'MASTER-ADD-GUARD');
    const plan = await createPlan(tenantA, patient.id, treatment.id, 1);
    await createPlanSession(tenantA, plan.id, 1);

    await expect(
      patientTreatmentPlanRepository.addSessionsToPlan({
        tenantId: tenantB,
        patientId: patient.id,
        patientTreatmentPlanId: plan.id,
        sessions: 2,
      })
    ).resolves.toBeUndefined();
    const [unchanged] = await db.select().from(planTable).where(eq(planTable.id, plan.id));
    expect(unchanged.totalSessions).toBe(1);
  });

  it('should append Sessions from the final assigned Sequenced Session snapshot', async () => {
    const patient = await createPatient(tenantA, 'MRN-ADD-SEQUENCED');
    const treatment = await createTreatment(tenantA, 'SEQUENCED', 'MASTER-ADD-SEQUENCED');
    const firstTemplate = await createTemplate(tenantA, treatment.id, 1);
    const finalTemplate = await createTemplate(tenantA, treatment.id, 2);
    const plan = await createPlan(tenantA, patient.id, treatment.id, 2, {
      sessionStructure: 'SEQUENCED',
    });
    await createPlanSession(tenantA, plan.id, 1, {
      treatmentSessionId: firstTemplate.id,
      label: 'Session 1 of 2 · First assigned snapshot',
      procedure: 'First procedure',
      durationMinutes: 30,
    });
    await createPlanSession(tenantA, plan.id, 2, {
      treatmentSessionId: finalTemplate.id,
      label: 'Session 2 of 2 · Final assigned snapshot',
      procedure: 'Final procedure',
      durationMinutes: 60,
    });

    const updated = await patientTreatmentPlanRepository.addSessionsToPlan({
      tenantId: tenantA,
      patientId: patient.id,
      patientTreatmentPlanId: plan.id,
      sessions: 2,
    });

    expect(updated).toMatchObject({ id: plan.id, totalSessions: 4 });
    expect(updated?.sessions.map((session) => session.sessionNumber)).toEqual([1, 2, 3, 4]);
    expect(updated?.sessions.map((session) => session.label)).toEqual([
      'Session 1 of 4 · First assigned snapshot',
      'Session 2 of 4 · Final assigned snapshot',
      'Session 3 of 4 · Final assigned snapshot',
      'Session 4 of 4 · Final assigned snapshot',
    ]);
    expect(updated?.sessions.slice(2)).toEqual([
      expect.objectContaining({
        treatmentSessionId: finalTemplate.id,
        label: 'Session 3 of 4 · Final assigned snapshot',
        procedure: 'Final procedure',
        durationMinutes: 60,
      }),
      expect.objectContaining({
        treatmentSessionId: finalTemplate.id,
        label: 'Session 4 of 4 · Final assigned snapshot',
        procedure: 'Final procedure',
        durationMinutes: 60,
      }),
    ]);
  });

  it('should reject appending when active Session numbering has drifted', async () => {
    const patient = await createPatient(tenantA, 'MRN-ADD-DRIFT');
    const treatment = await createTreatment(tenantA, 'SEQUENCED', 'MASTER-ADD-DRIFT');
    const plan = await createPlan(tenantA, patient.id, treatment.id, 2, {
      sessionStructure: 'SEQUENCED',
    });
    await createPlanSession(tenantA, plan.id, 1);
    await createPlanSession(tenantA, plan.id, 3);

    await expect(
      patientTreatmentPlanRepository.addSessionsToPlan({
        tenantId: tenantA,
        patientId: patient.id,
        patientTreatmentPlanId: plan.id,
        sessions: 1,
      })
    ).resolves.toBeUndefined();

    const [unchanged] = await db.select().from(planTable).where(eq(planTable.id, plan.id));
    const sessions = await db
      .select({ sessionNumber: sessionTable.sessionNumber })
      .from(sessionTable)
      .where(eq(sessionTable.patientTreatmentPlanId, plan.id));
    expect(unchanged.totalSessions).toBe(2);
    expect(sessions.map(({ sessionNumber }) => sessionNumber)).toEqual([1, 3]);
  });

  it('should reject a caller-supplied Session count for a Sequenced Treatment', async () => {
    const patient = await createPatient(tenantA, 'MRN-A');
    const treatment = await createTreatment(tenantA, 'SEQUENCED', 'MASTER-S');
    await createTemplate(tenantA, treatment.id, 1);
    await createTemplate(tenantA, treatment.id, 2);

    await expect(
      db.transaction((tx) =>
        patientTreatmentPlanRepository.createPlanFromTreatment(
          { tenantId: tenantA, patientId: patient.id, treatmentId: treatment.id, totalSessions: 9 },
          tx
        )
      )
    ).rejects.toThrow('Sequenced Treatment derives its count from Session templates');

    await expect(
      db
        .select()
        .from(planTable)
        .where(and(eq(planTable.tenantId, tenantA), eq(planTable.patientId, patient.id)))
    ).resolves.toEqual([]);
  });

  it('should roll back Plan creation with the caller transaction', async () => {
    const patient = await createPatient(tenantA, 'MRN-A');
    const treatment = await createTreatment(tenantA, 'REPEATABLE', 'MASTER-A');
    await createTemplate(tenantA, treatment.id, 1);

    await expect(
      db.transaction(async (tx) => {
        await patientTreatmentPlanRepository.createPlanFromTreatment(
          { tenantId: tenantA, patientId: patient.id, treatmentId: treatment.id, totalSessions: 2 },
          tx
        );
        throw new Error('force rollback');
      })
    ).rejects.toThrow('force rollback');

    const plans = await db
      .select()
      .from(planTable)
      .where(and(eq(planTable.tenantId, tenantA), eq(planTable.patientId, patient.id)));
    expect(plans).toEqual([]);
  });

  it('should reserve and release a Tenant-scoped Session using the caller transaction', async () => {
    const patient = await createPatient(tenantA, 'MRN-A');
    const treatment = await createTreatment(tenantA, 'REPEATABLE', 'MASTER-A');
    const plan = await createPlan(tenantA, patient.id, treatment.id, 1);
    const session = await createPlanSession(tenantA, plan.id, 1);
    const appointment = await createAppointment(
      tenantA,
      patient.id,
      'APT-ACT',
      plan.id,
      session.id
    );

    await db.transaction(async (tx) => {
      await patientTreatmentPlanRepository.reserveSession(session.id, appointment.id, tenantA, tx);
    });
    await expect(
      db
        .select()
        .from(reservationTable)
        .where(
          and(
            eq(reservationTable.tenantId, tenantA),
            eq(reservationTable.appointmentId, appointment.id),
            eq(reservationTable.isDeleted, false)
          )
        )
    ).resolves.toHaveLength(1);

    await db.transaction((tx) =>
      patientTreatmentPlanRepository.releaseReservationForAppointment(appointment.id, tenantA, tx)
    );
    const [released] = await db
      .select()
      .from(reservationTable)
      .where(eq(reservationTable.appointmentId, appointment.id));
    expect(released).toMatchObject({ isDeleted: true, deletedOn: expect.any(Date) });
  });

  it('should complete the Appointment Plan Session only from its completed Tenant-scoped Visit', async () => {
    const patient = await createPatient(tenantA, 'MRN-A');
    const treatment = await createTreatment(tenantA, 'REPEATABLE', 'MASTER-A');
    const plan = await createPlan(tenantA, patient.id, treatment.id, 1);
    const session = await createPlanSession(tenantA, plan.id, 1);
    const appointment = await createAppointment(
      tenantA,
      patient.id,
      'APT-ACT',
      plan.id,
      session.id
    );
    await db.insert(organization).values({
      id: tenantA,
      name: 'Plan tenant',
      slug: tenantA,
      createdAt: new Date(),
    });
    await db.insert(user).values({
      id: 'plan-read-doctor',
      name: 'Plan Doctor',
      email: 'plan-read-doctor@example.test',
    });
    const [specialty] = await db
      .insert(specialtyTable)
      .values({ tenantId: tenantA, name: 'General', code: 'GEN' })
      .returning();
    const [doctor] = await db
      .insert(doctorTable)
      .values({ tenantId: tenantA, userId: 'plan-read-doctor', specialtyId: specialty.id })
      .returning();
    const [visitType] = await db
      .insert(visitTypeTable)
      .values({ tenantId: tenantA, name: 'Procedure', code: 'PROC' })
      .returning();
    const completedAt = new Date('2026-10-01T06:00:00Z');
    const [visit] = await db
      .insert(visitTable)
      .values({
        tenantId: tenantA,
        appointmentId: appointment.id,
        patientId: patient.id,
        doctorId: doctor.id,
        visitTypeId: visitType.id,
        visitNumber: 'VST-1001',
        visitDate: '2026-10-01',
        queueToken: 1,
        status: 'COMPLETED',
        completedAt,
      })
      .returning();

    await db.transaction((tx) =>
      patientTreatmentPlanRepository.completeSessionForVisit(visit.id, appointment.id, tenantA, tx)
    );

    const [completed] = await db
      .select()
      .from(sessionTable)
      .where(and(eq(sessionTable.id, session.id), eq(sessionTable.tenantId, tenantA)));
    expect(completed).toMatchObject({
      completionStatus: 'COMPLETED',
      completionSource: 'VISIT',
      completedVisitId: visit.id,
      completedAt,
    });

    const changedVisitCompletedAt = new Date('2026-10-01T07:00:00Z');
    await db
      .update(visitTable)
      .set({ completedAt: changedVisitCompletedAt })
      .where(eq(visitTable.id, visit.id));
    await db.transaction((tx) =>
      patientTreatmentPlanRepository.completeSessionForVisit(visit.id, appointment.id, tenantA, tx)
    );
    const [stillCompleted] = await db
      .select()
      .from(sessionTable)
      .where(and(eq(sessionTable.id, session.id), eq(sessionTable.tenantId, tenantA)));
    expect(stillCompleted.completedAt).toEqual(completedAt);
  });

  it('should leave Plan Sessions unchanged for a historical Appointment without Plan references', async () => {
    const patient = await createPatient(tenantA, 'MRN-A');
    const treatment = await createTreatment(tenantA, 'REPEATABLE', 'MASTER-A');
    const plan = await createPlan(tenantA, patient.id, treatment.id, 1);
    const unrelatedSession = await createPlanSession(tenantA, plan.id, 1);
    const historicalAppointment = await createAppointment(tenantA, patient.id, 'APT-HIST');
    await db.insert(organization).values({
      id: tenantA,
      name: 'Plan tenant',
      slug: tenantA,
      createdAt: new Date(),
    });
    await db.insert(user).values({
      id: 'plan-history-doctor',
      name: 'Plan History Doctor',
      email: 'plan-history-doctor@example.test',
    });
    const [specialty] = await db
      .insert(specialtyTable)
      .values({ tenantId: tenantA, name: 'General', code: 'GEN' })
      .returning();
    const [doctor] = await db
      .insert(doctorTable)
      .values({ tenantId: tenantA, userId: 'plan-history-doctor', specialtyId: specialty.id })
      .returning();
    const [visitType] = await db
      .insert(visitTypeTable)
      .values({ tenantId: tenantA, name: 'Procedure', code: 'PROC' })
      .returning();
    const [visit] = await db
      .insert(visitTable)
      .values({
        tenantId: tenantA,
        appointmentId: historicalAppointment.id,
        patientId: patient.id,
        doctorId: doctor.id,
        visitTypeId: visitType.id,
        visitNumber: 'VST-1001',
        visitDate: '2026-10-01',
        queueToken: 1,
        status: 'COMPLETED',
        completedAt: new Date('2026-10-01T06:00:00Z'),
      })
      .returning();

    await db.transaction((tx) =>
      patientTreatmentPlanRepository.completeSessionForVisit(
        visit.id,
        historicalAppointment.id,
        tenantA,
        tx
      )
    );

    const [unchangedAppointment] = await db
      .select({
        planId: appointmentTable.patientTreatmentPlanId,
        sessionId: appointmentTable.patientTreatmentPlanSessionId,
      })
      .from(appointmentTable)
      .where(eq(appointmentTable.id, historicalAppointment.id));
    const [unchanged] = await db
      .select()
      .from(sessionTable)
      .where(eq(sessionTable.id, unrelatedSession.id));
    expect(unchangedAppointment).toEqual({ planId: null, sessionId: null });
    expect(unchanged).toMatchObject({
      completionStatus: 'PENDING',
      completionSource: null,
      completedVisitId: null,
      completedAt: null,
    });
  });
});

async function createVisit(
  tenantId: string,
  patientId: number,
  visitNumber: string,
  overrides: Partial<typeof visitTable.$inferInsert> = {}
) {
  const doctorUserId = `${tenantId}-doctor`;
  const [existingDoctor] = await db
    .select({ id: doctorTable.id })
    .from(doctorTable)
    .where(eq(doctorTable.userId, doctorUserId))
    .limit(1);
  let doctorId = existingDoctor?.id;

  if (!doctorId) {
    await db
      .insert(organization)
      .values({ id: tenantId, name: tenantId, slug: tenantId, createdAt: new Date() })
      .onConflictDoNothing();
    await db.insert(user).values({
      id: doctorUserId,
      name: 'Session Doctor',
      email: `${doctorUserId}@example.test`,
    });
    const [specialty] = await db
      .insert(specialtyTable)
      .values({ tenantId, name: 'General', code: 'GEN' })
      .returning();
    const [doctor] = await db
      .insert(doctorTable)
      .values({ tenantId, userId: doctorUserId, specialtyId: specialty.id })
      .returning();
    doctorId = doctor.id;
  }

  const [visitType] = await db
    .insert(visitTypeTable)
    .values({ tenantId, name: `Procedure ${visitNumber}`, code: visitNumber.slice(-6) })
    .returning();
  const [visit] = await db
    .insert(visitTable)
    .values({
      tenantId,
      patientId,
      doctorId,
      visitNumber,
      visitTypeId: visitType.id,
      visitDate: '2026-11-10',
      queueToken: 1,
      status: 'IN_CONSULTATION',
      ...overrides,
    })
    .returning();

  return visit;
}

async function readSession(id: number) {
  const [session] = await db.select().from(sessionTable).where(eq(sessionTable.id, id));
  return session;
}

describe('Patient Treatment Plan Session plan and start', () => {
  async function setup() {
    const patient = await createPatient(tenantA, 'MRN-START');
    const treatment = await createTreatment(tenantA, 'REPEATABLE', 'MASTER-S');
    const template = await createTemplate(tenantA, treatment.id, 1);
    const plan = await createPlan(tenantA, patient.id, treatment.id, 2);
    const first = await createPlanSession(tenantA, plan.id, 1, {
      treatmentSessionId: template.id,
    });
    const second = await createPlanSession(tenantA, plan.id, 2, {
      treatmentSessionId: template.id,
    });

    return { patient, template, plan, first, second };
  }

  function target(
    patientId: number,
    planId: number,
    sessionId: number,
    tenantId: string = tenantA
  ) {
    return {
      tenantId,
      patientId,
      patientTreatmentPlanId: planId,
      patientTreatmentPlanSessionId: sessionId,
    };
  }

  it('should edit only the Patient Session snapshot and leave the Treatment template unchanged', async () => {
    const { patient, template, plan, first, second } = await setup();

    const updated = await patientTreatmentPlanRepository.updateSessionPlan({
      ...target(patient.id, plan.id, first.id),
      plan: { procedure: 'Abhyanga with Ksheerabala taila', durationMinutes: 50, warning: null },
    });

    expect(updated?.sessions.find((session) => session.id === first.id)).toMatchObject({
      procedure: 'Abhyanga with Ksheerabala taila',
      durationMinutes: 50,
      warning: null,
    });
    expect(await readSession(second.id)).toMatchObject({ procedure: 'Snapshot procedure 2' });
    const [unchangedTemplate] = await db
      .select()
      .from(templateTable)
      .where(eq(templateTable.id, template.id));
    expect(unchangedTemplate).toMatchObject({ procedure: 'Procedure 1', durationMinutes: 45 });
  });

  it('should not edit a Session from another Tenant, a completed Session, or a stopped Plan', async () => {
    const { patient, plan, first, second } = await setup();
    await db
      .update(sessionTable)
      .set({ completionStatus: 'COMPLETED', completionSource: 'LEGACY_IMPORT' })
      .where(eq(sessionTable.id, second.id));
    const plan2 = { procedure: 'Changed' };

    await expect(
      patientTreatmentPlanRepository.updateSessionPlan({
        ...target(patient.id, plan.id, first.id, tenantB),
        plan: plan2,
      })
    ).resolves.toBeUndefined();
    await expect(
      patientTreatmentPlanRepository.updateSessionPlan({
        ...target(patient.id, plan.id, second.id),
        plan: plan2,
      })
    ).resolves.toBeUndefined();

    await db.update(planTable).set({ statusOverride: 'STOPPED' }).where(eq(planTable.id, plan.id));
    await expect(
      patientTreatmentPlanRepository.updateSessionPlan({
        ...target(patient.id, plan.id, first.id),
        plan: plan2,
      })
    ).resolves.toBeUndefined();
    expect(await readSession(first.id)).toMatchObject({ procedure: 'Snapshot procedure 1' });
  });

  it('should not edit a Session once it is In Progress in a Visit', async () => {
    const { patient, plan, first } = await setup();
    const visit = await createVisit(tenantA, patient.id, 'VST-START-EDIT');
    await patientTreatmentPlanRepository.startSession({
      ...target(patient.id, plan.id, first.id),
      visitId: visit.id,
    });

    await expect(
      patientTreatmentPlanRepository.updateSessionPlan({
        ...target(patient.id, plan.id, first.id),
        plan: { procedure: 'Changed mid-treatment' },
      })
    ).resolves.toBeUndefined();
    expect(await readSession(first.id)).toMatchObject({ procedure: 'Snapshot procedure 1' });
  });

  it('should not start a Session in a Visit that is no longer active or belongs to another Patient', async () => {
    const { patient, plan, first } = await setup();
    const otherPatient = await createPatient(tenantA, 'MRN-START-OTHER');
    const completed = await createVisit(tenantA, patient.id, 'VST-START-DONE', {
      status: 'COMPLETED',
      completedAt: new Date('2026-11-10T06:00:00Z'),
    });
    const cancelled = await createVisit(tenantA, patient.id, 'VST-START-CXL', {
      status: 'CANCELLED',
      queueToken: 2,
    });
    const deleted = await createVisit(tenantA, patient.id, 'VST-START-DEL', { isDeleted: true });
    const otherPatientVisit = await createVisit(tenantA, otherPatient.id, 'VST-START-OTHER', {
      queueToken: 3,
    });

    for (const visit of [completed, cancelled, deleted, otherPatientVisit]) {
      await expect(
        patientTreatmentPlanRepository.startSession({
          ...target(patient.id, plan.id, first.id),
          visitId: visit.id,
        })
      ).resolves.toBeUndefined();
    }
    expect(await readSession(first.id)).toMatchObject({ startedVisitId: null, startedAt: null });
  });

  it('should not strand a Session when the Visit completes while the Session is being started', async () => {
    const { patient, plan, first } = await setup();
    const visit = await createVisit(tenantA, patient.id, 'VST-START-RACE');
    let visitLocked!: () => void;
    const locked = new Promise<void>((resolve) => (visitLocked = resolve));
    let startIssued!: () => void;
    const issued = new Promise<void>((resolve) => (startIssued = resolve));

    // Mirrors the Visit transition: lock the Visit, complete it, complete its started Sessions.
    const completeVisit = db.transaction(async (tx) => {
      await tx.select().from(visitTable).where(eq(visitTable.id, visit.id)).for('update');
      visitLocked();
      await issued;
      await tx
        .update(visitTable)
        .set({ status: 'COMPLETED', completedAt: new Date('2026-11-10T06:00:00Z') })
        .where(eq(visitTable.id, visit.id));
      await patientTreatmentPlanRepository.completeStartedSessionsForVisit(visit.id, tenantA, tx);
    });

    await locked;
    const start = patientTreatmentPlanRepository.startSession({
      ...target(patient.id, plan.id, first.id),
      visitId: visit.id,
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    startIssued();

    await completeVisit;
    await expect(start).resolves.toBeUndefined();
    expect(await readSession(first.id)).toMatchObject({
      completionStatus: 'PENDING',
      startedVisitId: null,
      startedAt: null,
    });
  });

  it('should start a pending Session in a Visit and mark it In Progress and not bookable', async () => {
    const { patient, plan, first } = await setup();
    const visit = await createVisit(tenantA, patient.id, 'VST-START-1');

    const started = await patientTreatmentPlanRepository.startSession({
      ...target(patient.id, plan.id, first.id),
      visitId: visit.id,
    });

    expect(started).not.toBe('visit-taken');
    const startedPlan = started === 'visit-taken' ? undefined : started;

    expect(startedPlan?.sessions.find((session) => session.id === first.id)).toMatchObject({
      startedVisitId: visit.id,
      startedAt: expect.any(Date),
      completionStatus: 'PENDING',
      isBookable: false,
      unavailableReason: 'IN_PROGRESS',
    });
    await expect(
      db.transaction((tx) =>
        patientTreatmentPlanRepository.getPlanSessionForBooking(
          plan.id,
          first.id,
          patient.id,
          tenantA,
          tx
        )
      )
    ).resolves.toBeUndefined();
  });

  it('should not start an already started Session or one from another Tenant', async () => {
    const { patient, plan, first } = await setup();
    const visit = await createVisit(tenantA, patient.id, 'VST-START-2');
    const input = { ...target(patient.id, plan.id, first.id), visitId: visit.id };

    await patientTreatmentPlanRepository.startSession(input);

    await expect(patientTreatmentPlanRepository.startSession(input)).resolves.toBeUndefined();
    await expect(
      patientTreatmentPlanRepository.startSession({ ...input, tenantId: tenantB })
    ).resolves.toBeUndefined();
  });

  it('should allow only one started Session of a Plan per Visit', async () => {
    const { patient, plan, first, second } = await setup();
    const visit = await createVisit(tenantA, patient.id, 'VST-START-3');

    await patientTreatmentPlanRepository.startSession({
      ...target(patient.id, plan.id, first.id),
      visitId: visit.id,
    });

    await expect(
      patientTreatmentPlanRepository.startSession({
        ...target(patient.id, plan.id, second.id),
        visitId: visit.id,
      })
    ).rejects.toMatchObject({
      cause: expect.objectContaining({
        code: '23505',
        constraint: 'patient_treatment_plan_session_tenant_plan_started_visit_idx',
      }),
    });
  });

  it('should not start a Session in a Visit where another Session of the Plan was completed', async () => {
    const { patient, plan, first, second } = await setup();
    const visit = await createVisit(tenantA, patient.id, 'VST-START-TAKEN');
    await db
      .update(sessionTable)
      .set({
        completionStatus: 'COMPLETED',
        completionSource: 'SOURCE_SYNC',
        completedVisitId: visit.id,
        completedAt: new Date('2026-11-10T06:00:00Z'),
      })
      .where(eq(sessionTable.id, first.id));

    await expect(
      patientTreatmentPlanRepository.startSession({
        ...target(patient.id, plan.id, second.id),
        visitId: visit.id,
      })
    ).resolves.toBe('visit-taken');
    expect(await readSession(second.id)).toMatchObject({ startedVisitId: null });
  });

  it('should complete Sessions started in a completed Visit with the Visit completion time', async () => {
    const { patient, plan, first, second } = await setup();
    const completedAt = new Date('2026-11-10T06:00:00Z');
    const visit = await createVisit(tenantA, patient.id, 'VST-START-4');
    await patientTreatmentPlanRepository.startSession({
      ...target(patient.id, plan.id, first.id),
      visitId: visit.id,
    });
    await db
      .update(visitTable)
      .set({ status: 'COMPLETED', completedAt })
      .where(eq(visitTable.id, visit.id));

    await db.transaction((tx) =>
      patientTreatmentPlanRepository.completeStartedSessionsForVisit(visit.id, tenantB, tx)
    );
    expect(await readSession(first.id)).toMatchObject({ completionStatus: 'PENDING' });

    await db.transaction((tx) =>
      patientTreatmentPlanRepository.completeStartedSessionsForVisit(visit.id, tenantA, tx)
    );

    expect(await readSession(first.id)).toMatchObject({
      completionStatus: 'COMPLETED',
      completionSource: 'VISIT',
      completedVisitId: visit.id,
      completedAt,
      startedVisitId: visit.id,
    });
    expect(await readSession(second.id)).toMatchObject({ completionStatus: 'PENDING' });
  });

  it('should not complete started Sessions while the Visit is still active', async () => {
    const { patient, plan, first } = await setup();
    const visit = await createVisit(tenantA, patient.id, 'VST-START-5');
    await patientTreatmentPlanRepository.startSession({
      ...target(patient.id, plan.id, first.id),
      visitId: visit.id,
    });

    await db.transaction((tx) =>
      patientTreatmentPlanRepository.completeStartedSessionsForVisit(visit.id, tenantA, tx)
    );

    expect(await readSession(first.id)).toMatchObject({
      completionStatus: 'PENDING',
      startedVisitId: visit.id,
    });
  });

  it('should release started Sessions back to pending for a Tenant-scoped Visit', async () => {
    const { patient, plan, first } = await setup();
    const visit = await createVisit(tenantA, patient.id, 'VST-START-6');
    await patientTreatmentPlanRepository.startSession({
      ...target(patient.id, plan.id, first.id),
      visitId: visit.id,
    });

    await db.transaction((tx) =>
      patientTreatmentPlanRepository.releaseStartedSessionsForVisit(visit.id, tenantB, tx)
    );
    expect(await readSession(first.id)).toMatchObject({ startedVisitId: visit.id });

    await db.transaction((tx) =>
      patientTreatmentPlanRepository.releaseStartedSessionsForVisit(visit.id, tenantA, tx)
    );

    expect(await readSession(first.id)).toMatchObject({
      completionStatus: 'PENDING',
      startedVisitId: null,
      startedAt: null,
    });
    const [current] = await patientTreatmentPlanRepository.getCurrentByPatientId(
      patient.id,
      tenantA
    );
    expect(current.sessions.find((session) => session.id === first.id)).toMatchObject({
      isBookable: true,
      unavailableReason: null,
    });
  });
});
