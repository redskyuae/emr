import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import { and, eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { db } from '@/app/db';
import { admitSource as admitSourceTable } from '@/app/db/schema/admit-source';
import { appointment as appointmentTable } from '@/app/db/schema/appointment';
import { appointmentMode as appointmentModeTable } from '@/app/db/schema/appointment-mode';
import { appointmentReason as appointmentReasonTable } from '@/app/db/schema/appointment-reason';
import { appointmentStatus as appointmentStatusTable } from '@/app/db/schema/appointment-status';
import { appointmentType as appointmentTypeTable } from '@/app/db/schema/appointment-type';
import { organization, user } from '@/app/db/schema/auth';
import { clinicalNote as clinicalNoteTable } from '@/app/db/schema/clinical-note';
import { clinicalNoteType as clinicalNoteTypeTable } from '@/app/db/schema/clinical-note-type';
import { doctor as doctorTable } from '@/app/db/schema/doctor';
import { patient as patientTable } from '@/app/db/schema/patient';
import {
  patientTreatmentPlan as patientTreatmentPlanTable,
  patientTreatmentPlanSession as patientTreatmentPlanSessionTable,
  patientTreatmentPlanSessionReservation as patientTreatmentPlanSessionReservationTable,
} from '@/app/db/schema/patient-treatment-plan';
import { specialty as specialtyTable } from '@/app/db/schema/specialty';
import {
  treatment as treatmentTable,
  treatmentSession as treatmentSessionTable,
} from '@/app/db/schema/treatment';
import { visit as visitTable } from '@/app/db/schema/visit';
import { visitType as visitTypeTable } from '@/app/db/schema/visit-type';
import { admitSourceRepository } from '../../admit-source/repository/admit-source-repository';
import type { AppointmentStatusCategory } from '../../appointment-status/schemas/appointment-status-schema';
import { patientTreatmentPlanRepository } from '../../patient-treatment-plan/repository/patient-treatment-plan-repository';
import { visitDocumentRepository } from '../../visit-document/repository/visit-document-repository';
import type { ValidatedCheckInVisitData } from '../schemas/visit-schema';
import { visitRepository } from './visit-repository';

const tenantA = 'tenant-a-test';
const tenantB = 'tenant-b-test';
const TODAY = '2026-07-16';

type TenantFixtures = {
  doctorId: number;
  patientId: number;
  visitTypeId: number;
};

async function createTenant(tenantId: string) {
  await db
    .insert(organization)
    .values({ id: tenantId, name: tenantId, slug: tenantId, createdAt: new Date() })
    .onConflictDoNothing();
}

async function createDoctor(tenantId: string, name = 'Dr Mehta') {
  const userId = randomUUID();
  await db.insert(user).values({ id: userId, name, email: `${userId}@example.com` });
  const [specialty] = await db
    .insert(specialtyTable)
    .values({ name: `Cardiology ${userId.slice(0, 6)}`, code: userId.slice(0, 6), tenantId })
    .returning({ id: specialtyTable.id });
  const [doctor] = await db
    .insert(doctorTable)
    .values({ tenantId, userId, specialtyId: specialty.id })
    .returning({ id: doctorTable.id });

  return doctor.id;
}

let mrnSequence = 0;

async function createPatient(tenantId: string, firstName = 'Asha') {
  mrnSequence += 1;
  const [patient] = await db
    .insert(patientTable)
    .values({
      tenantId,
      mrn: `MRN-${String(1000 + mrnSequence)}`,
      firstName,
      lastName: 'Rao',
      phone: '+91-9876543210',
      registrationStatus: 'registered',
    })
    .returning({ id: patientTable.id });

  return patient.id;
}

async function createVisitType(tenantId: string) {
  const [visitType] = await db
    .insert(visitTypeTable)
    .values({ tenantId, name: 'OPD Consultation', code: 'OPD' })
    .returning({ id: visitTypeTable.id });

  return visitType.id;
}

async function createAdmitSource(tenantId: string) {
  const [admitSource] = await db
    .insert(admitSourceTable)
    .values({ tenantId, name: 'Doctor Referral', code: 'DOCREF' })
    .returning({ id: admitSourceTable.id });

  return admitSource.id;
}

async function createTenantFixtures(tenantId: string): Promise<TenantFixtures> {
  await createTenant(tenantId);

  return {
    doctorId: await createDoctor(tenantId),
    patientId: await createPatient(tenantId),
    visitTypeId: await createVisitType(tenantId),
  };
}

async function createAppointment(
  tenantId: string,
  fixtures: TenantFixtures,
  category: AppointmentStatusCategory = 'SCHEDULED'
) {
  const [mode] = await db
    .insert(appointmentModeTable)
    .values({ tenantId, name: 'In-person', code: 'INP' })
    .returning({ id: appointmentModeTable.id });
  const [type] = await db
    .insert(appointmentTypeTable)
    .values({ tenantId, name: 'New Consultation', code: 'NEW' })
    .returning({ id: appointmentTypeTable.id });
  const [reason] = await db
    .insert(appointmentReasonTable)
    .values({ tenantId, name: 'Consultation', code: 'CONS' })
    .returning({ id: appointmentReasonTable.id });

  // Every system category must exist so the Visit transitions can resolve them.
  await db
    .insert(appointmentStatusTable)
    .values(
      (['SCHEDULED', 'CONFIRMED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED', 'NO_SHOW'] as const).map(
        (statusCategory) => ({
          tenantId,
          name: statusCategory,
          code: statusCategory.slice(0, 3),
          category: statusCategory,
          isSystem: true,
        })
      )
    )
    .onConflictDoNothing();
  const statuses = await db
    .select({ id: appointmentStatusTable.id, category: appointmentStatusTable.category })
    .from(appointmentStatusTable)
    .where(eq(appointmentStatusTable.tenantId, tenantId));

  const statusId = statuses.find((status) => status.category === category)!.id;

  const [appointment] = await db
    .insert(appointmentTable)
    .values({
      tenantId,
      bookingNumber: `APT-${String(1000 + Math.floor(Math.random() * 8999))}`,
      patientId: fixtures.patientId,
      doctorId: fixtures.doctorId,
      appointmentModeId: mode.id,
      appointmentTypeId: type.id,
      appointmentReasonId: reason.id,
      appointmentStatusId: statusId,
      slotDate: TODAY,
      rotaName: 'Morning',
    })
    .returning({ id: appointmentTable.id });

  return {
    appointmentId: appointment.id,
    statusIdsByCategory: new Map(statuses.map((status) => [status.category, status.id])),
  };
}

async function createPlanLinkedProcedureAppointments(
  tenantId: string,
  fixtures: TenantFixtures,
  sessionCount = 2
) {
  const statuses = await db
    .insert(appointmentStatusTable)
    .values(
      (['SCHEDULED', 'CONFIRMED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED', 'NO_SHOW'] as const).map(
        (category) => ({
          tenantId,
          category,
          name: category,
          code: category.slice(0, 3),
          isSystem: true,
        })
      )
    )
    .returning({ id: appointmentStatusTable.id, category: appointmentStatusTable.category });
  const scheduledStatus = statuses.find((status) => status.category === 'SCHEDULED');
  if (!scheduledStatus) throw new Error('scheduled status not created');
  const [treatment] = await db
    .insert(treatmentTable)
    .values({
      tenantId,
      name: 'Abhyanga Therapy',
      code: 'ABHY',
      sessionStructure: 'REPEATABLE',
      defaultTotalSessions: sessionCount,
    })
    .returning({ id: treatmentTable.id });
  const [plan] = await db
    .insert(patientTreatmentPlanTable)
    .values({
      tenantId,
      patientId: fixtures.patientId,
      treatmentId: treatment.id,
      treatmentName: 'Abhyanga Therapy',
      treatmentCode: 'ABHY',
      sessionStructure: 'REPEATABLE',
      totalSessions: sessionCount,
    })
    .returning({ id: patientTreatmentPlanTable.id });
  const sessions = await db
    .insert(patientTreatmentPlanSessionTable)
    .values(
      Array.from({ length: sessionCount }, (_, index) => ({
        tenantId,
        patientTreatmentPlanId: plan.id,
        sessionNumber: index + 1,
        label: `Session ${index + 1}`,
        procedure: 'Abhyanga Therapy',
      }))
    )
    .returning({ id: patientTreatmentPlanSessionTable.id });

  const appointments: { id: number }[] = [];
  for (const [index, session] of sessions.entries()) {
    const [appointment] = await db
      .insert(appointmentTable)
      .values({
        tenantId,
        bookingPath: 'PROCEDURE',
        bookingNumber: `APT-PLAN-${index + 1}`,
        patientId: fixtures.patientId,
        doctorId: fixtures.doctorId,
        appointmentStatusId: scheduledStatus.id,
        treatmentId: treatment.id,
        patientTreatmentPlanId: plan.id,
        patientTreatmentPlanSessionId: session.id,
        slotDate: TODAY,
        startTime: `${String(10 + index).padStart(2, '0')}:00`,
        endTime: `${String(11 + index).padStart(2, '0')}:00`,
      })
      .returning({ id: appointmentTable.id });

    await db.insert(patientTreatmentPlanSessionReservationTable).values({
      tenantId,
      appointmentId: appointment.id,
      patientTreatmentPlanSessionId: session.id,
    });
    appointments.push(appointment);
  }

  return { plan, sessions, appointments };
}

const checkInData = (
  tenantId: string,
  fixtures: TenantFixtures,
  overrides: Partial<ValidatedCheckInVisitData> = {}
): ValidatedCheckInVisitData => ({
  tenantId,
  patientId: fixtures.patientId,
  doctorId: fixtures.doctorId,
  visitTypeId: fixtures.visitTypeId,
  visitDate: TODAY,
  ...overrides,
});

async function appointmentStatusCategoryOf(appointmentId: number) {
  const [row] = await db
    .select({ category: appointmentStatusTable.category })
    .from(appointmentTable)
    .innerJoin(
      appointmentStatusTable,
      eq(appointmentStatusTable.id, appointmentTable.appointmentStatusId)
    )
    .where(eq(appointmentTable.id, appointmentId));

  return row.category;
}

async function planSessionCompletionOf(sessionId: number) {
  const [row] = await db
    .select({
      completedAt: patientTreatmentPlanSessionTable.completedAt,
      completionSource: patientTreatmentPlanSessionTable.completionSource,
      completedVisitId: patientTreatmentPlanSessionTable.completedVisitId,
      completionStatus: patientTreatmentPlanSessionTable.completionStatus,
    })
    .from(patientTreatmentPlanSessionTable)
    .where(eq(patientTreatmentPlanSessionTable.id, sessionId));

  return row;
}

describe('Visit repository', () => {
  let fixturesA: TenantFixtures;

  beforeEach(async () => {
    mrnSequence = 0;
    fixturesA = await createTenantFixtures(tenantA);
  });

  it('finds only a completed, visible Patient Visit inside the three-year window and Tenant', async () => {
    const created = await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
    if (!created.success) throw new Error(created.outcome);
    expect(
      await visitRepository.findLatestCompletedVisitForPatient(
        tenantA,
        fixturesA.patientId,
        TODAY,
        TODAY
      )
    ).toBeUndefined();

    await visitRepository.startConsultation(created.data.id, tenantA);
    await visitRepository.completeVisit(created.data.id, tenantA);
    expect(
      await visitRepository.findLatestCompletedVisitForPatient(
        tenantA,
        fixturesA.patientId,
        TODAY,
        TODAY
      )
    ).toMatchObject({ visitNumber: created.data.visitNumber, visitDate: TODAY });
    expect(
      await visitRepository.findLatestCompletedVisitForPatient(
        tenantB,
        fixturesA.patientId,
        TODAY,
        TODAY
      )
    ).toBeUndefined();
    expect(
      await visitRepository.findLatestCompletedVisitForPatient(
        tenantA,
        fixturesA.patientId,
        '2026-07-17',
        '2026-10-19'
      )
    ).toBeUndefined();

    await visitRepository.deleteVisit(created.data.id, tenantA);
    expect(
      await visitRepository.findLatestCompletedVisitForPatient(
        tenantA,
        fixturesA.patientId,
        TODAY,
        TODAY
      )
    ).toBeUndefined();
  });

  describe('checkInVisit', () => {
    it('should create a walk-in visit with a generated visit number and first queue token', async () => {
      const result = await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));

      expect(result).toMatchObject({
        success: true,
        data: {
          visitNumber: 'VST-1001',
          queueToken: 1,
          status: 'CHECKED_IN',
          visitDate: '16-07-2026',
          appointment: null,
        },
      });
    });

    it('should record the Admit Source supplied at check-in', async () => {
      const admitSourceId = await createAdmitSource(tenantA);

      const result = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { admitSourceId })
      );

      expect(result).toMatchObject({
        success: true,
        data: { admitSource: { id: admitSourceId, name: 'Doctor Referral', code: 'DOCREF' } },
      });
    });

    it('should leave the Admit Source empty when none is supplied', async () => {
      const result = await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));

      expect(result).toMatchObject({ success: true, data: { admitSource: null } });
    });

    it('should still read a Visit whose Admit Source was soft-deleted', async () => {
      const admitSourceId = await createAdmitSource(tenantA);
      const result = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { admitSourceId })
      );
      if (!result.success) throw new Error('Check-in failed');

      await admitSourceRepository.deleteAdmitSource(admitSourceId, tenantA);

      await expect(visitRepository.getVisitById(result.data.id, tenantA)).resolves.toMatchObject({
        admitSource: { id: admitSourceId, name: 'Doctor Referral' },
      });
    });

    it('should attach documents supplied at check-in to the created visit', async () => {
      const result = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, {
          documents: [
            {
              fileName: 'referral.pdf',
              fileUrl: 'https://blob.vercel-storage.com/x/referral-abc.pdf',
              contentType: 'application/pdf',
              fileSize: 2048,
            },
          ],
        })
      );

      expect(result.success).toBe(true);
      if (!result.success) return;

      await expect(visitDocumentRepository.listByVisit(tenantA, result.data.id)).resolves.toEqual([
        expect.objectContaining({ fileName: 'referral.pdf' }),
      ]);
    });

    it('should embed the patient, doctor and visit type in the created visit', async () => {
      const result = await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));

      expect(result).toMatchObject({
        success: true,
        data: {
          patient: { id: fixturesA.patientId, mrn: 'MRN-1001', firstName: 'Asha' },
          doctor: { id: fixturesA.doctorId, name: 'Dr Mehta' },
          visitType: { code: 'OPD' },
        },
      });
    });

    it('should increment the visit number sequence per tenant', async () => {
      await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      const secondPatient = await createPatient(tenantA, 'Bilal');

      const second = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { patientId: secondPatient })
      );

      expect(second).toMatchObject({ success: true, data: { visitNumber: 'VST-1002' } });
    });

    it('should start each tenant visit number sequence independently', async () => {
      const fixturesB = await createTenantFixtures(tenantB);

      await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      const tenantBVisit = await visitRepository.checkInVisit(checkInData(tenantB, fixturesB));

      expect(tenantBVisit).toMatchObject({ success: true, data: { visitNumber: 'VST-1001' } });
    });

    it('should increment the queue token per doctor per day', async () => {
      const secondPatient = await createPatient(tenantA, 'Bilal');

      await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      const second = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { patientId: secondPatient })
      );

      expect(second).toMatchObject({ success: true, data: { queueToken: 2 } });
    });

    it('should give each doctor their own token 1 on the same day', async () => {
      const otherDoctor = await createDoctor(tenantA, 'Dr Iyer');
      const secondPatient = await createPatient(tenantA, 'Bilal');

      await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      const second = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { patientId: secondPatient, doctorId: otherDoctor })
      );

      expect(second).toMatchObject({ success: true, data: { queueToken: 1 } });
    });

    it('should restart the queue token on the next day', async () => {
      const secondPatient = await createPatient(tenantA, 'Bilal');

      await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      const nextDay = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { patientId: secondPatient, visitDate: '2026-07-17' })
      );

      expect(nextDay).toMatchObject({ success: true, data: { queueToken: 1 } });
    });

    it('should not reuse the queue token of a cancelled visit', async () => {
      const secondPatient = await createPatient(tenantA, 'Bilal');
      const first = await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));

      if (!first.success) throw new Error('check-in failed');
      await visitRepository.cancelVisit(first.data.id, tenantA, 'Patient left');

      const second = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { patientId: secondPatient })
      );

      expect(second).toMatchObject({ success: true, data: { queueToken: 2 } });
    });

    it('should create a Visit without a Doctor and read it back with no Doctor', async () => {
      const result = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { doctorId: null })
      );

      expect(result).toMatchObject({ success: true, data: { doctor: null, queueToken: 1 } });
      if (!result.success) throw new Error('check-in failed');
      await expect(visitRepository.getVisitById(result.data.id, tenantA)).resolves.toMatchObject({
        doctor: null,
        patient: { id: fixturesA.patientId },
      });
    });

    it('should number Doctorless Visits in their own daily queue, apart from each Doctor', async () => {
      const secondPatient = await createPatient(tenantA, 'Bilal');
      const thirdPatient = await createPatient(tenantA, 'Chitra');

      await visitRepository.checkInVisit(checkInData(tenantA, fixturesA, { doctorId: null }));
      const secondUnassigned = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { patientId: secondPatient, doctorId: null })
      );
      const doctorVisit = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { patientId: thirdPatient })
      );

      expect(secondUnassigned).toMatchObject({ success: true, data: { queueToken: 2 } });
      expect(doctorVisit).toMatchObject({ success: true, data: { queueToken: 1 } });
    });

    it('should restart the unassigned queue per Tenant and per day', async () => {
      const fixturesB = await createTenantFixtures(tenantB);
      const secondPatient = await createPatient(tenantA, 'Bilal');

      await visitRepository.checkInVisit(checkInData(tenantA, fixturesA, { doctorId: null }));
      const tenantBVisit = await visitRepository.checkInVisit(
        checkInData(tenantB, fixturesB, { doctorId: null })
      );
      const nextDay = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, {
          patientId: secondPatient,
          doctorId: null,
          visitDate: '2026-07-17',
        })
      );

      expect(tenantBVisit).toMatchObject({ success: true, data: { queueToken: 1 } });
      expect(nextDay).toMatchObject({ success: true, data: { queueToken: 1 } });
    });

    it('should list a Doctorless Visit and leave it out of a Doctor filter', async () => {
      const created = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { doctorId: null })
      );
      if (!created.success) throw new Error('check-in failed');

      const all = await visitRepository.getVisits({ tenantId: tenantA, visitDate: TODAY });
      const byDoctor = await visitRepository.getVisits({
        tenantId: tenantA,
        visitDate: TODAY,
        doctorId: fixturesA.doctorId,
      });

      expect(all).toMatchObject({ data: [{ id: created.data.id, doctor: null }] });
      expect(byDoctor).toMatchObject({ data: [] });
    });

    it('should move the linked appointment to its checked-in status', async () => {
      const { appointmentId } = await createAppointment(tenantA, fixturesA);

      await visitRepository.checkInVisit(checkInData(tenantA, fixturesA, { appointmentId }));

      await expect(appointmentStatusCategoryOf(appointmentId)).resolves.toBe('CHECKED_IN');
    });

    it('should embed the linked appointment booking number in the visit', async () => {
      const { appointmentId } = await createAppointment(tenantA, fixturesA);

      const result = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { appointmentId })
      );

      expect(result).toMatchObject({
        success: true,
        data: { appointment: { id: appointmentId } },
      });
    });

    it('should reject a second active visit for the same patient', async () => {
      await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));

      await expect(visitRepository.checkInVisit(checkInData(tenantA, fixturesA))).rejects.toThrow();
    });

    it('should allow a new visit once the previous one is completed', async () => {
      const first = await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      if (!first.success) throw new Error('check-in failed');

      await visitRepository.startConsultation(first.data.id, tenantA);
      await visitRepository.completeVisit(first.data.id, tenantA);

      await expect(
        visitRepository.checkInVisit(checkInData(tenantA, fixturesA))
      ).resolves.toMatchObject({ success: true });
    });

    it('should allow re-check-in of the same appointment after its visit is cancelled', async () => {
      const { appointmentId } = await createAppointment(tenantA, fixturesA);
      const first = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { appointmentId })
      );
      if (!first.success) throw new Error('check-in failed');

      await visitRepository.cancelVisit(first.data.id, tenantA, 'Wrong patient');

      await expect(
        visitRepository.checkInVisit(checkInData(tenantA, fixturesA, { appointmentId }))
      ).resolves.toMatchObject({ success: true });
    });

    it('should reject a second non-cancelled visit for the same appointment', async () => {
      const { appointmentId } = await createAppointment(tenantA, fixturesA);
      const first = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { appointmentId })
      );
      if (!first.success) throw new Error('check-in failed');

      // Free the patient so only the appointment index can reject the second check-in.
      await visitRepository.startConsultation(first.data.id, tenantA);
      await visitRepository.completeVisit(first.data.id, tenantA);

      await expect(
        visitRepository.checkInVisit(checkInData(tenantA, fixturesA, { appointmentId }))
      ).resolves.toEqual({ success: false, outcome: 'appointment-ineligible' });
    });

    it('should return the not-configured outcome and roll back when no system checked-in status exists', async () => {
      const [status] = await db
        .insert(appointmentStatusTable)
        .values({
          tenantId: tenantA,
          name: 'Scheduled',
          code: 'SCH',
          category: 'SCHEDULED',
          isSystem: true,
        })
        .returning({ id: appointmentStatusTable.id });
      const [mode] = await db
        .insert(appointmentModeTable)
        .values({ tenantId: tenantA, name: 'In-person', code: 'INP' })
        .returning({ id: appointmentModeTable.id });
      const [type] = await db
        .insert(appointmentTypeTable)
        .values({ tenantId: tenantA, name: 'New', code: 'NEW' })
        .returning({ id: appointmentTypeTable.id });
      const [reason] = await db
        .insert(appointmentReasonTable)
        .values({ tenantId: tenantA, name: 'Consultation', code: 'CONS' })
        .returning({ id: appointmentReasonTable.id });
      const [appointment] = await db
        .insert(appointmentTable)
        .values({
          tenantId: tenantA,
          bookingNumber: 'APT-1001',
          patientId: fixturesA.patientId,
          doctorId: fixturesA.doctorId,
          appointmentModeId: mode.id,
          appointmentTypeId: type.id,
          appointmentReasonId: reason.id,
          appointmentStatusId: status.id,
          slotDate: TODAY,
          rotaName: 'Morning',
        })
        .returning({ id: appointmentTable.id });

      // The caller gets the typed outcome, not a thrown TransactionRollbackError,
      // so the command can map it to a clean 409 rather than a 500.
      await expect(
        visitRepository.checkInVisit(
          checkInData(tenantA, fixturesA, { appointmentId: appointment.id })
        )
      ).resolves.toEqual({ success: false, outcome: 'appointment-status-not-configured' });

      // The rollback must leave no half-created Visit behind.
      await expect(
        visitRepository.findActiveVisitByPatientId(tenantA, fixturesA.patientId)
      ).resolves.toBeUndefined();
    });
  });

  describe('transitions', () => {
    it('should leave a linked Patient Treatment Plan Session pending on Check-in and Visit cancellation', async () => {
      const { sessions, appointments } = await createPlanLinkedProcedureAppointments(
        tenantA,
        fixturesA,
        1
      );
      const created = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { appointmentId: appointments[0].id })
      );
      if (!created.success) throw new Error('check-in failed');

      await expect(planSessionCompletionOf(sessions[0].id)).resolves.toMatchObject({
        completionStatus: 'PENDING',
        completionSource: null,
        completedVisitId: null,
        completedAt: null,
      });

      await visitRepository.cancelVisit(created.data.id, tenantA, 'Patient left');

      await expect(planSessionCompletionOf(sessions[0].id)).resolves.toMatchObject({
        completionStatus: 'PENDING',
        completionSource: null,
        completedVisitId: null,
        completedAt: null,
      });
    });

    it('should complete the linked Patient Treatment Plan Session with Visit metadata', async () => {
      const { sessions, appointments } = await createPlanLinkedProcedureAppointments(
        tenantA,
        fixturesA
      );
      const created = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { appointmentId: appointments[0].id })
      );
      if (!created.success) throw new Error('check-in failed');
      await visitRepository.startConsultation(created.data.id, tenantA);

      const result = await visitRepository.completeVisit(created.data.id, tenantA);

      expect(result).toMatchObject({ outcome: 'updated', data: { status: 'COMPLETED' } });
      if (result.outcome !== 'updated') throw new Error('completion failed');
      const completedSession = await planSessionCompletionOf(sessions[0].id);
      expect(completedSession).toEqual({
        completionStatus: 'COMPLETED',
        completionSource: 'VISIT',
        completedVisitId: created.data.id,
        completedAt: result.data.completedAt,
      });
      await expect(
        patientTreatmentPlanRepository.getCurrentByPatientId(fixturesA.patientId, tenantA)
      ).resolves.toMatchObject([{ status: 'IN_PROGRESS', completedSessions: 1 }]);
    });

    it('should not complete a Plan Session linked from a non-Procedure Appointment', async () => {
      const { plan, sessions } = await createPlanLinkedProcedureAppointments(tenantA, fixturesA, 1);
      const consultation = await createAppointment(tenantA, fixturesA);
      await db
        .update(appointmentTable)
        .set({
          patientTreatmentPlanId: plan.id,
          patientTreatmentPlanSessionId: sessions[0].id,
        })
        .where(eq(appointmentTable.id, consultation.appointmentId));
      const created = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { appointmentId: consultation.appointmentId })
      );
      if (!created.success) throw new Error('check-in failed');
      await visitRepository.startConsultation(created.data.id, tenantA);
      await visitRepository.completeVisit(created.data.id, tenantA);

      await expect(planSessionCompletionOf(sessions[0].id)).resolves.toMatchObject({
        completionStatus: 'PENDING',
        completionSource: null,
        completedVisitId: null,
      });
    });

    it('should complete the final Plan Session once under the Visit transition guard', async () => {
      const { sessions, appointments } = await createPlanLinkedProcedureAppointments(
        tenantA,
        fixturesA,
        1
      );
      const created = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { appointmentId: appointments[0].id })
      );
      if (!created.success) throw new Error('check-in failed');
      await visitRepository.startConsultation(created.data.id, tenantA);
      const completed = await visitRepository.completeVisit(created.data.id, tenantA);
      if (completed.outcome !== 'updated') throw new Error('completion failed');
      const originalSessionCompletion = await planSessionCompletionOf(sessions[0].id);

      await expect(visitRepository.completeVisit(created.data.id, tenantA)).resolves.toMatchObject({
        outcome: 'invalid-status',
        data: { status: 'COMPLETED' },
      });

      await expect(planSessionCompletionOf(sessions[0].id)).resolves.toEqual(
        originalSessionCompletion
      );
      await expect(
        patientTreatmentPlanRepository.getCurrentByPatientId(fixturesA.patientId, tenantA)
      ).resolves.toEqual([]);
    });

    it('should start a consultation and stamp the timestamp', async () => {
      const created = await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      if (!created.success) throw new Error('check-in failed');

      const result = await visitRepository.startConsultation(created.data.id, tenantA);

      expect(result.outcome).toBe('updated');
      expect(result).toMatchObject({ data: { status: 'IN_CONSULTATION' } });
      if (result.outcome === 'updated') {
        expect(result.data.consultationStartedAt).toBeInstanceOf(Date);
      }
    });

    it('should reject starting a visit that is already in consultation', async () => {
      const created = await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      if (!created.success) throw new Error('check-in failed');
      await visitRepository.startConsultation(created.data.id, tenantA);

      const result = await visitRepository.startConsultation(created.data.id, tenantA);

      expect(result.outcome).toBe('invalid-status');
    });

    it('should reject completing a visit that has not started', async () => {
      const created = await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      if (!created.success) throw new Error('check-in failed');

      const result = await visitRepository.completeVisit(created.data.id, tenantA);

      expect(result.outcome).toBe('invalid-status');
    });

    it('should complete a visit and move the appointment to completed', async () => {
      const { appointmentId } = await createAppointment(tenantA, fixturesA);
      const created = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { appointmentId })
      );
      if (!created.success) throw new Error('check-in failed');
      await visitRepository.startConsultation(created.data.id, tenantA);

      const result = await visitRepository.completeVisit(created.data.id, tenantA);

      expect(result).toMatchObject({ outcome: 'updated', data: { status: 'COMPLETED' } });
      await expect(appointmentStatusCategoryOf(appointmentId)).resolves.toBe('COMPLETED');
    });

    it('should cancel a checked-in visit and return the appointment to scheduled', async () => {
      const { appointmentId } = await createAppointment(tenantA, fixturesA);
      const created = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { appointmentId })
      );
      if (!created.success) throw new Error('check-in failed');
      await expect(appointmentStatusCategoryOf(appointmentId)).resolves.toBe('CHECKED_IN');

      const result = await visitRepository.cancelVisit(created.data.id, tenantA, 'Patient left');

      expect(result).toMatchObject({
        outcome: 'updated',
        data: { status: 'CANCELLED', cancellationReason: 'Patient left' },
      });
      await expect(appointmentStatusCategoryOf(appointmentId)).resolves.toBe('SCHEDULED');
    });

    it('should cancel a visit that is in consultation', async () => {
      const created = await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      if (!created.success) throw new Error('check-in failed');
      await visitRepository.startConsultation(created.data.id, tenantA);

      const result = await visitRepository.cancelVisit(created.data.id, tenantA, 'Patient left');

      expect(result).toMatchObject({ outcome: 'updated', data: { status: 'CANCELLED' } });
    });

    it('should reject cancelling a completed visit', async () => {
      const created = await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      if (!created.success) throw new Error('check-in failed');
      await visitRepository.startConsultation(created.data.id, tenantA);
      await visitRepository.completeVisit(created.data.id, tenantA);

      const result = await visitRepository.cancelVisit(created.data.id, tenantA, 'Too late');

      expect(result.outcome).toBe('invalid-status');
    });

    it('should return the not-configured outcome and roll back when the completed status is missing', async () => {
      // Seed every category except COMPLETED, so check-in succeeds but completing cannot.
      const { appointmentId } = await createAppointment(tenantA, fixturesA);
      await db
        .delete(appointmentStatusTable)
        .where(
          and(
            eq(appointmentStatusTable.tenantId, tenantA),
            eq(appointmentStatusTable.category, 'COMPLETED')
          )
        );

      const created = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { appointmentId })
      );
      if (!created.success) throw new Error('check-in failed');
      await visitRepository.startConsultation(created.data.id, tenantA);

      await expect(visitRepository.completeVisit(created.data.id, tenantA)).resolves.toEqual({
        outcome: 'appointment-status-not-configured',
      });

      // The Visit must not be left Completed when its Appointment could not follow.
      await expect(visitRepository.getVisitById(created.data.id, tenantA)).resolves.toMatchObject({
        status: 'IN_CONSULTATION',
      });
      await expect(appointmentStatusCategoryOf(appointmentId)).resolves.toBe('CHECKED_IN');
    });

    it('should roll back Plan Session completion when the Appointment cannot move to completed', async () => {
      const { sessions, appointments } = await createPlanLinkedProcedureAppointments(
        tenantA,
        fixturesA,
        1
      );
      await db
        .delete(appointmentStatusTable)
        .where(
          and(
            eq(appointmentStatusTable.tenantId, tenantA),
            eq(appointmentStatusTable.category, 'COMPLETED')
          )
        );
      const created = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { appointmentId: appointments[0].id })
      );
      if (!created.success) throw new Error('check-in failed');
      await visitRepository.startConsultation(created.data.id, tenantA);

      await expect(visitRepository.completeVisit(created.data.id, tenantA)).resolves.toEqual({
        outcome: 'appointment-status-not-configured',
      });

      await expect(planSessionCompletionOf(sessions[0].id)).resolves.toMatchObject({
        completionStatus: 'PENDING',
        completionSource: null,
        completedVisitId: null,
        completedAt: null,
      });
    });

    it('should leave Plan Sessions unchanged for a historical Procedure Appointment without Plan references', async () => {
      const { sessions } = await createPlanLinkedProcedureAppointments(tenantA, fixturesA, 1);
      const [scheduledStatus] = await db
        .select({ id: appointmentStatusTable.id })
        .from(appointmentStatusTable)
        .where(
          and(
            eq(appointmentStatusTable.tenantId, tenantA),
            eq(appointmentStatusTable.category, 'SCHEDULED')
          )
        );
      const [historicalAppointment] = await db
        .insert(appointmentTable)
        .values({
          tenantId: tenantA,
          bookingPath: 'PROCEDURE',
          bookingNumber: 'APT-HISTORICAL',
          patientId: fixturesA.patientId,
          doctorId: fixturesA.doctorId,
          appointmentStatusId: scheduledStatus.id,
          slotDate: TODAY,
          startTime: '15:00',
          endTime: '16:00',
        })
        .returning({ id: appointmentTable.id });
      const created = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { appointmentId: historicalAppointment.id })
      );
      if (!created.success) throw new Error('check-in failed');
      await visitRepository.startConsultation(created.data.id, tenantA);

      await expect(visitRepository.completeVisit(created.data.id, tenantA)).resolves.toMatchObject({
        outcome: 'updated',
        data: { status: 'COMPLETED' },
      });

      await expect(planSessionCompletionOf(sessions[0].id)).resolves.toMatchObject({
        completionStatus: 'PENDING',
        completionSource: null,
        completedVisitId: null,
        completedAt: null,
      });
    });

    it('should not transition a visit belonging to another tenant', async () => {
      const created = await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      if (!created.success) throw new Error('check-in failed');

      await expect(
        visitRepository.startConsultation(created.data.id, tenantB)
      ).resolves.toMatchObject({ outcome: 'not-found' });
    });

    it('should return not-found for an unknown visit', async () => {
      await expect(visitRepository.completeVisit(9999, tenantA)).resolves.toMatchObject({
        outcome: 'not-found',
      });
    });

    it('should leave a walk-in transition unaffected by appointment status wiring', async () => {
      const created = await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      if (!created.success) throw new Error('check-in failed');
      await visitRepository.startConsultation(created.data.id, tenantA);

      await expect(visitRepository.completeVisit(created.data.id, tenantA)).resolves.toMatchObject({
        outcome: 'updated',
        data: { status: 'COMPLETED', appointment: null },
      });
    });
  });

  describe('reads', () => {
    it('should not read a visit created by another tenant', async () => {
      const created = await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      if (!created.success) throw new Error('check-in failed');

      await expect(visitRepository.getVisitById(created.data.id, tenantB)).resolves.toBeUndefined();
    });

    it('should exclude soft-deleted visits from reads', async () => {
      const created = await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      if (!created.success) throw new Error('check-in failed');

      await visitRepository.deleteVisit(created.data.id, tenantA);

      await expect(visitRepository.getVisitById(created.data.id, tenantA)).resolves.toBeUndefined();
    });

    it('should return the visit when soft deleting and free the patient', async () => {
      const created = await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      if (!created.success) throw new Error('check-in failed');

      await expect(visitRepository.deleteVisit(created.data.id, tenantA)).resolves.toMatchObject({
        outcome: 'deleted',
        data: { visitNumber: 'VST-1001' },
      });
      await expect(
        visitRepository.findActiveVisitByPatientId(tenantA, fixturesA.patientId)
      ).resolves.toBeUndefined();
    });

    it('should return the appointment to scheduled when deleting an active linked visit', async () => {
      const { appointmentId } = await createAppointment(tenantA, fixturesA);
      const created = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { appointmentId })
      );
      if (!created.success) throw new Error('check-in failed');
      await expect(appointmentStatusCategoryOf(appointmentId)).resolves.toBe('CHECKED_IN');

      await expect(visitRepository.deleteVisit(created.data.id, tenantA)).resolves.toMatchObject({
        outcome: 'deleted',
      });

      // Otherwise the Appointment is stranded in Checked In with no visible
      // Visit, and Check-in refuses it forever.
      await expect(appointmentStatusCategoryOf(appointmentId)).resolves.toBe('SCHEDULED');
    });

    it('should leave the appointment untouched when deleting a completed visit', async () => {
      const { appointmentId } = await createAppointment(tenantA, fixturesA);
      const created = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { appointmentId })
      );
      if (!created.success) throw new Error('check-in failed');
      await visitRepository.startConsultation(created.data.id, tenantA);
      await visitRepository.completeVisit(created.data.id, tenantA);

      await visitRepository.deleteVisit(created.data.id, tenantA);

      // A Completed Appointment is real history — deleting the Visit record
      // must not rewind it to Scheduled.
      await expect(appointmentStatusCategoryOf(appointmentId)).resolves.toBe('COMPLETED');
    });

    it('should not soft-delete a visit belonging to another tenant', async () => {
      const created = await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      if (!created.success) throw new Error('check-in failed');

      await expect(visitRepository.deleteVisit(created.data.id, tenantB)).resolves.toEqual({
        outcome: 'not-found',
      });
      await expect(visitRepository.getVisitById(created.data.id, tenantA)).resolves.toBeDefined();
    });

    it('should find the active visit for a patient and stop after it closes', async () => {
      const created = await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      if (!created.success) throw new Error('check-in failed');

      await expect(
        visitRepository.findActiveVisitByPatientId(tenantA, fixturesA.patientId)
      ).resolves.toMatchObject({ id: created.data.id });

      await visitRepository.cancelVisit(created.data.id, tenantA, 'Left');

      await expect(
        visitRepository.findActiveVisitByPatientId(tenantA, fixturesA.patientId)
      ).resolves.toBeUndefined();
    });

    it('should isolate the active-visit lookup by tenant', async () => {
      await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));

      await expect(
        visitRepository.findActiveVisitByPatientId(tenantB, fixturesA.patientId)
      ).resolves.toBeUndefined();
    });

    it('should find a non-cancelled visit by appointment and ignore cancelled ones', async () => {
      const { appointmentId } = await createAppointment(tenantA, fixturesA);
      const created = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { appointmentId })
      );
      if (!created.success) throw new Error('check-in failed');

      await expect(
        visitRepository.findNonCancelledVisitByAppointmentId(tenantA, appointmentId)
      ).resolves.toMatchObject({ id: created.data.id });

      await visitRepository.cancelVisit(created.data.id, tenantA, 'Left');

      await expect(
        visitRepository.findNonCancelledVisitByAppointmentId(tenantA, appointmentId)
      ).resolves.toBeUndefined();
    });

    it('should expose the clinical capture context and isolate it by tenant', async () => {
      const created = await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      if (!created.success) throw new Error('check-in failed');

      await expect(
        visitRepository.getVisitForClinicalCapture(tenantA, created.data.id)
      ).resolves.toEqual({
        id: created.data.id,
        patientId: fixturesA.patientId,
        status: 'CHECKED_IN',
      });
      await expect(
        visitRepository.getVisitForClinicalCapture(tenantB, created.data.id)
      ).resolves.toBeUndefined();
    });

    it('should update the chief complaint and remarks', async () => {
      const created = await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      if (!created.success) throw new Error('check-in failed');

      await expect(
        visitRepository.updateVisit(created.data.id, tenantA, {
          chiefComplaint: 'Fever for 3 days',
          remarks: 'Referred by GP',
        })
      ).resolves.toMatchObject({ chiefComplaint: 'Fever for 3 days', remarks: 'Referred by GP' });
    });

    it('should not update a visit belonging to another tenant', async () => {
      const created = await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      if (!created.success) throw new Error('check-in failed');

      await expect(
        visitRepository.updateVisit(created.data.id, tenantB, { chiefComplaint: 'Hijacked' })
      ).resolves.toBeUndefined();
    });
  });

  describe('amendVisit', () => {
    async function createCompletedVisit() {
      const created = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { chiefComplaint: 'Fever', remarks: 'Walk-in' })
      );
      if (!created.success) throw new Error('check-in failed');
      await visitRepository.startConsultation(created.data.id, tenantA);
      const completed = await visitRepository.completeVisit(created.data.id, tenantA);
      if (completed.outcome !== 'updated') throw new Error(completed.outcome);

      return completed.data;
    }

    async function createTreatmentWithSession(tenantId: string) {
      const [treatment] = await db
        .insert(treatmentTable)
        .values({ tenantId, name: 'Abhyanga Therapy', code: 'ABHY' })
        .returning({ id: treatmentTable.id });
      const [session] = await db
        .insert(treatmentSessionTable)
        .values({
          tenantId,
          treatmentId: treatment.id,
          sessionNumber: 1,
          label: 'Session 1',
          procedure: 'Abhyanga Therapy',
          durationMinutes: 50,
          setupMinutes: 10,
          cleaningMinutes: 5,
        })
        .returning({ id: treatmentSessionTable.id });

      return { treatmentId: treatment.id, treatmentSessionId: session.id };
    }

    it('should skip a Queue Token an amend moved into the unassigned queue', async () => {
      const completed = await createCompletedVisit();
      const secondPatient = await createPatient(tenantA, 'Bilal');
      const thirdPatient = await createPatient(tenantA, 'Chitra');

      await visitRepository.amendVisit(completed.id, tenantA, {
        doctorId: null,
        remarks: undefined,
        treatmentId: null,
        admitSourceId: null,
        visitTypeId: fixturesA.visitTypeId,
        chiefComplaint: undefined,
        treatmentSessionId: null,
      });
      const next = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { patientId: secondPatient, doctorId: null })
      );
      const after = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { patientId: thirdPatient, doctorId: null })
      );

      expect(completed.queueToken).toBe(1);
      expect(next).toMatchObject({ success: true, data: { queueToken: 2 } });
      expect(after).toMatchObject({ success: true, data: { queueToken: 3 } });
    });

    it("should skip a Queue Token an amend moved into another Doctor's queue", async () => {
      const completed = await createCompletedVisit();
      const otherDoctorId = await createDoctor(tenantA, 'Dr Iyer');
      const secondPatient = await createPatient(tenantA, 'Bilal');

      await visitRepository.amendVisit(completed.id, tenantA, {
        doctorId: otherDoctorId,
        remarks: undefined,
        treatmentId: null,
        admitSourceId: null,
        visitTypeId: fixturesA.visitTypeId,
        chiefComplaint: undefined,
        treatmentSessionId: null,
      });
      const next = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { patientId: secondPatient, doctorId: otherDoctorId })
      );

      expect(completed.queueToken).toBe(1);
      expect(next).toMatchObject({ success: true, data: { queueToken: 2 } });
    });

    it('should rewrite every encounter detail and leave the lifecycle untouched', async () => {
      const completed = await createCompletedVisit();
      const doctorId = await createDoctor(tenantA, 'Dr Iyer');
      const admitSourceId = await createAdmitSource(tenantA);
      const [visitType] = await db
        .insert(visitTypeTable)
        .values({ tenantId: tenantA, name: 'Follow-up', code: 'FUP' })
        .returning({ id: visitTypeTable.id });
      const { treatmentId, treatmentSessionId } = await createTreatmentWithSession(tenantA);

      const amended = await visitRepository.amendVisit(completed.id, tenantA, {
        doctorId,
        admitSourceId,
        treatmentId,
        treatmentSessionId,
        remarks: 'Corrected after review',
        visitTypeId: visitType.id,
        chiefComplaint: 'Fever for 3 days',
      });

      expect(amended).toMatchObject({
        id: completed.id,
        status: 'COMPLETED',
        visitDate: completed.visitDate,
        queueToken: completed.queueToken,
        visitNumber: completed.visitNumber,
        checkedInAt: completed.checkedInAt,
        completedAt: completed.completedAt,
        consultationStartedAt: completed.consultationStartedAt,
        remarks: 'Corrected after review',
        chiefComplaint: 'Fever for 3 days',
        doctor: { id: doctorId, name: 'Dr Iyer' },
        visitType: { id: visitType.id, code: 'FUP' },
        admitSource: { id: admitSourceId, code: 'DOCREF' },
        treatment: { id: treatmentId, code: 'ABHY' },
        treatmentSession: { id: treatmentSessionId, sessionNumber: 1 },
      });
    });

    it('should clear the optional details when they are null or absent', async () => {
      const completed = await createCompletedVisit();

      const amended = await visitRepository.amendVisit(completed.id, tenantA, {
        doctorId: fixturesA.doctorId,
        visitTypeId: fixturesA.visitTypeId,
        treatmentId: null,
        admitSourceId: null,
        treatmentSessionId: null,
        remarks: undefined,
        chiefComplaint: undefined,
      });

      expect(amended).toMatchObject({
        remarks: null,
        treatment: null,
        admitSource: null,
        chiefComplaint: null,
        treatmentSession: null,
      });
    });

    it('should not amend a Visit belonging to another Tenant', async () => {
      const completed = await createCompletedVisit();

      await expect(
        visitRepository.amendVisit(completed.id, tenantB, {
          doctorId: fixturesA.doctorId,
          visitTypeId: fixturesA.visitTypeId,
          treatmentId: null,
          admitSourceId: null,
          treatmentSessionId: null,
          remarks: undefined,
          chiefComplaint: 'Hijacked',
        })
      ).resolves.toBeUndefined();
      await expect(visitRepository.getVisitById(completed.id, tenantA)).resolves.toMatchObject({
        chiefComplaint: 'Fever',
      });
    });

    it('should not amend a soft-deleted Visit', async () => {
      const completed = await createCompletedVisit();
      await visitRepository.deleteVisit(completed.id, tenantA);

      await expect(
        visitRepository.amendVisit(completed.id, tenantA, {
          doctorId: fixturesA.doctorId,
          visitTypeId: fixturesA.visitTypeId,
          treatmentId: null,
          admitSourceId: null,
          treatmentSessionId: null,
          remarks: undefined,
          chiefComplaint: 'Too late',
        })
      ).resolves.toBeUndefined();
    });
  });

  describe('countVisitsByStatus', () => {
    it('should count one day of the tenant by status with zeros for missing statuses', async () => {
      const fixturesB = await createTenantFixtures(tenantB);
      const [bilal, chitra] = await Promise.all([
        createPatient(tenantA, 'Bilal'),
        createPatient(tenantA, 'Chitra'),
      ]);

      await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      const started = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { patientId: bilal })
      );
      if (!started.success) throw new Error(started.outcome);
      await visitRepository.startConsultation(started.data.id, tenantA);
      await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { patientId: chitra, visitDate: '2026-07-17' })
      );
      await visitRepository.checkInVisit(checkInData(tenantB, fixturesB));

      await expect(
        visitRepository.countVisitsByStatus({ tenantId: tenantA, visitDate: TODAY })
      ).resolves.toEqual({ CHECKED_IN: 1, IN_CONSULTATION: 1, COMPLETED: 0, CANCELLED: 0 });
    });

    it('should filter by Doctor and skip deleted Visits', async () => {
      const otherDoctor = await createDoctor(tenantA, 'Dr Rao');
      const [bilal, chitra] = await Promise.all([
        createPatient(tenantA, 'Bilal'),
        createPatient(tenantA, 'Chitra'),
      ]);

      await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { patientId: bilal, doctorId: otherDoctor })
      );
      const deleted = await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { patientId: chitra })
      );
      if (!deleted.success) throw new Error(deleted.outcome);
      await visitRepository.deleteVisit(deleted.data.id, tenantA);

      await expect(
        visitRepository.countVisitsByStatus({
          tenantId: tenantA,
          visitDate: TODAY,
          doctorId: fixturesA.doctorId,
        })
      ).resolves.toEqual({ CHECKED_IN: 1, IN_CONSULTATION: 0, COMPLETED: 0, CANCELLED: 0 });
    });
  });

  describe('doctorSignedAt', () => {
    async function doctorUserId(fixtures: TenantFixtures) {
      const [doctor] = await db
        .select({ userId: doctorTable.userId })
        .from(doctorTable)
        .where(eq(doctorTable.id, fixtures.doctorId));

      return doctor.userId;
    }

    /** A note on the Visit, written by the fixtures' Doctor unless another author is given. */
    async function createVisitNote(
      tenantId: string,
      fixtures: TenantFixtures,
      visitId: number,
      note: {
        status: 'draft' | 'signed';
        signedAt?: Date;
        isDeleted?: boolean;
        authorUserId?: string;
      }
    ) {
      const [noteType] = await db
        .insert(clinicalNoteTypeTable)
        .values({ tenantId, name: `Consultation ${randomUUID()}`, code: randomUUID().slice(0, 8) })
        .returning({ id: clinicalNoteTypeTable.id });
      const authorUserId = note.authorUserId ?? (await doctorUserId(fixtures));

      await db.insert(clinicalNoteTable).values({
        tenantId,
        visitId,
        patientId: fixtures.patientId,
        noteTypeId: noteType.id,
        recordedByUserId: authorUserId,
        ...note,
        authorUserId,
      });
    }

    async function checkInAndStart(tenantId: string, fixtures: TenantFixtures) {
      const created = await visitRepository.checkInVisit(checkInData(tenantId, fixtures));
      if (!created.success) throw new Error('check-in failed');
      await visitRepository.startConsultation(created.data.id, tenantId);

      return created.data.id;
    }

    it('should leave a Visit without a signed Clinical Note unsigned', async () => {
      const visitId = await checkInAndStart(tenantA, fixturesA);
      await createVisitNote(tenantA, fixturesA, visitId, { status: 'draft' });

      await expect(visitRepository.getVisitById(visitId, tenantA)).resolves.toMatchObject({
        status: 'IN_CONSULTATION',
        doctorSignedAt: null,
      });
    });

    it('should read the latest signing of the Visit Clinical Notes in the list and by ID', async () => {
      const visitId = await checkInAndStart(tenantA, fixturesA);
      const firstSignedAt = new Date('2026-07-16T05:00:00.000Z');
      const latestSignedAt = new Date('2026-07-16T06:30:00.000Z');
      await createVisitNote(tenantA, fixturesA, visitId, {
        status: 'signed',
        signedAt: firstSignedAt,
      });
      await createVisitNote(tenantA, fixturesA, visitId, {
        status: 'signed',
        signedAt: latestSignedAt,
      });

      await expect(visitRepository.getVisitById(visitId, tenantA)).resolves.toMatchObject({
        doctorSignedAt: latestSignedAt,
      });
      const list = await visitRepository.getVisits({ tenantId: tenantA, visitDate: TODAY });
      expect(list.data).toEqual([
        expect.objectContaining({ id: visitId, doctorSignedAt: latestSignedAt }),
      ]);
    });

    it('should ignore a soft-deleted signed Clinical Note', async () => {
      const visitId = await checkInAndStart(tenantA, fixturesA);
      await createVisitNote(tenantA, fixturesA, visitId, {
        status: 'signed',
        signedAt: new Date('2026-07-16T05:00:00.000Z'),
        isDeleted: true,
      });

      await expect(visitRepository.getVisitById(visitId, tenantA)).resolves.toMatchObject({
        doctorSignedAt: null,
      });
    });

    it('should ignore a signed Clinical Note written by anyone but the Visit Doctor', async () => {
      const visitId = await checkInAndStart(tenantA, fixturesA);
      // For example a nurse signing a Nursing note during the consultation.
      await createVisitNote(tenantA, fixturesA, visitId, {
        status: 'signed',
        signedAt: new Date('2026-07-16T05:00:00.000Z'),
        authorUserId: 'nurse-user',
      });

      await expect(visitRepository.getVisitById(visitId, tenantA)).resolves.toMatchObject({
        doctorSignedAt: null,
      });
    });

    it('should ignore a signed Clinical Note recorded by another Tenant', async () => {
      const fixturesB = await createTenantFixtures(tenantB);
      const visitId = await checkInAndStart(tenantA, fixturesA);
      // Written by the Visit Doctor, so only the Tenant filter keeps it out.
      await createVisitNote(tenantB, fixturesB, visitId, {
        status: 'signed',
        signedAt: new Date('2026-07-16T05:00:00.000Z'),
        authorUserId: await doctorUserId(fixturesA),
      });

      await expect(visitRepository.getVisitById(visitId, tenantA)).resolves.toMatchObject({
        doctorSignedAt: null,
      });
    });
  });

  describe('getVisits', () => {
    it('should list only the tenant visits for a day ordered by queue token', async () => {
      const fixturesB = await createTenantFixtures(tenantB);
      const secondPatient = await createPatient(tenantA, 'Bilal');

      await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { patientId: secondPatient })
      );
      await visitRepository.checkInVisit(checkInData(tenantB, fixturesB));

      const result = await visitRepository.getVisits({ tenantId: tenantA, visitDate: TODAY });

      expect(result.total).toBe(2);
      expect(result.data.map((visit) => visit.queueToken)).toEqual([1, 2]);
    });

    it('should filter by visit date', async () => {
      const secondPatient = await createPatient(tenantA, 'Bilal');
      await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { patientId: secondPatient, visitDate: '2026-07-17' })
      );

      const result = await visitRepository.getVisits({
        tenantId: tenantA,
        visitDate: '2026-07-17',
      });

      expect(result.total).toBe(1);
      expect(result.data[0].visitDate).toBe('17-07-2026');
    });

    it('should filter by an inclusive date range ordered most recent first', async () => {
      const patients = await Promise.all(
        ['Bilal', 'Chitra', 'Dev'].map((name) => createPatient(tenantA, name))
      );
      const dates = ['2026-07-10', '2026-07-12', '2026-07-14'];

      await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { visitDate: '2026-07-09' })
      );
      for (const [index, visitDate] of dates.entries()) {
        await visitRepository.checkInVisit(
          checkInData(tenantA, fixturesA, { patientId: patients[index], visitDate })
        );
      }

      const result = await visitRepository.getVisits({
        tenantId: tenantA,
        fromDate: '2026-07-10',
        toDate: '2026-07-14',
      });

      expect(result.total).toBe(3);
      expect(result.data.map((visit) => visit.visitDate)).toEqual([
        '14-07-2026',
        '12-07-2026',
        '10-07-2026',
      ]);
      await expect(
        visitRepository.getVisits({ tenantId: tenantA, fromDate: '2026-07-13' })
      ).resolves.toMatchObject({ total: 1 });
      await expect(
        visitRepository.getVisits({ tenantId: tenantA, toDate: '2026-07-10' })
      ).resolves.toMatchObject({ total: 2 });
    });

    it('should not leak another tenant visits into a date range', async () => {
      const fixturesB = await createTenantFixtures(tenantB);
      await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      await visitRepository.checkInVisit(checkInData(tenantB, fixturesB));

      const result = await visitRepository.getVisits({
        tenantId: tenantA,
        fromDate: '2026-07-01',
        toDate: '2026-07-31',
      });

      expect(result.total).toBe(1);
      expect(result.data[0].tenantId).toBe(tenantA);
    });

    it('should filter by Visit Type', async () => {
      const [followUp] = await db
        .insert(visitTypeTable)
        .values({ tenantId: tenantA, name: 'Follow-up', code: 'FUP' })
        .returning({ id: visitTypeTable.id });
      const secondPatient = await createPatient(tenantA, 'Bilal');
      await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { patientId: secondPatient, visitTypeId: followUp.id })
      );

      const result = await visitRepository.getVisits({
        tenantId: tenantA,
        visitTypeId: followUp.id,
      });

      expect(result.total).toBe(1);
      expect(result.data[0].visitType.code).toBe('FUP');
    });

    it('should filter by doctor, status and patient', async () => {
      const otherDoctor = await createDoctor(tenantA, 'Dr Iyer');
      const secondPatient = await createPatient(tenantA, 'Bilal');
      const first = await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      if (!first.success) throw new Error('check-in failed');
      await visitRepository.startConsultation(first.data.id, tenantA);
      await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { patientId: secondPatient, doctorId: otherDoctor })
      );

      await expect(
        visitRepository.getVisits({ tenantId: tenantA, doctorId: otherDoctor })
      ).resolves.toMatchObject({ total: 1 });
      await expect(
        visitRepository.getVisits({ tenantId: tenantA, status: 'IN_CONSULTATION' })
      ).resolves.toMatchObject({ total: 1 });
      await expect(
        visitRepository.getVisits({ tenantId: tenantA, patientId: secondPatient })
      ).resolves.toMatchObject({ total: 1 });
    });

    it('should search by visit number, mrn, phone and patient name', async () => {
      await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));

      await expect(
        visitRepository.getVisits({ tenantId: tenantA, query: 'VST-1001' })
      ).resolves.toMatchObject({ total: 1 });
      await expect(
        visitRepository.getVisits({ tenantId: tenantA, query: 'MRN-1001' })
      ).resolves.toMatchObject({ total: 1 });
      await expect(
        visitRepository.getVisits({ tenantId: tenantA, query: 'asha' })
      ).resolves.toMatchObject({ total: 1 });
      await expect(
        visitRepository.getVisits({ tenantId: tenantA, query: '9876543210' })
      ).resolves.toMatchObject({ total: 1 });
      await expect(
        visitRepository.getVisits({ tenantId: tenantA, query: 'asha rao' })
      ).resolves.toMatchObject({ total: 1 });
      await expect(
        visitRepository.getVisits({ tenantId: tenantA, query: 'nobody' })
      ).resolves.toMatchObject({ total: 0 });
    });

    it('should search an imported visit by its legacy visit number', async () => {
      const created = await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      if (!created.success) throw new Error('check-in failed');
      await db
        .update(visitTable)
        .set({ legacyVisitNumber: '1453' })
        .where(eq(visitTable.id, created.data.id));

      const result = await visitRepository.getVisits({ tenantId: tenantA, query: '1453' });

      expect(result.total).toBe(1);
      expect(result.data[0].legacyVisitNumber).toBe('1453');
    });

    it('should exclude soft-deleted visits from the list', async () => {
      const created = await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      if (!created.success) throw new Error('check-in failed');
      await visitRepository.deleteVisit(created.data.id, tenantA);

      await expect(visitRepository.getVisits({ tenantId: tenantA })).resolves.toMatchObject({
        total: 0,
      });
    });

    it('should paginate results', async () => {
      const secondPatient = await createPatient(tenantA, 'Bilal');
      await visitRepository.checkInVisit(checkInData(tenantA, fixturesA));
      await visitRepository.checkInVisit(
        checkInData(tenantA, fixturesA, { patientId: secondPatient })
      );

      const page = await visitRepository.getVisits({
        tenantId: tenantA,
        visitDate: TODAY,
        page: 2,
        limit: 1,
      });

      expect(page.total).toBe(2);
      expect(page.data.map((visit) => visit.queueToken)).toEqual([2]);
    });
  });
});

describe('Visit repository started Patient Treatment Plan Sessions', () => {
  let fixtures: TenantFixtures;

  beforeEach(async () => {
    mrnSequence = 0;
    fixtures = await createTenantFixtures(tenantA);
  });

  async function startWalkInSession() {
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
      })
      .returning({ id: patientTreatmentPlanSessionTable.id });
    const created = await visitRepository.checkInVisit(checkInData(tenantA, fixtures));
    if (!created.success) throw new Error(created.outcome);
    await patientTreatmentPlanRepository.startSession({
      tenantId: tenantA,
      patientId: fixtures.patientId,
      patientTreatmentPlanId: plan.id,
      patientTreatmentPlanSessionId: session.id,
      visitId: created.data.id,
    });

    return { visitId: created.data.id, sessionId: session.id };
  }

  async function startedStateOf(sessionId: number) {
    const [row] = await db
      .select({
        startedAt: patientTreatmentPlanSessionTable.startedAt,
        startedVisitId: patientTreatmentPlanSessionTable.startedVisitId,
      })
      .from(patientTreatmentPlanSessionTable)
      .where(eq(patientTreatmentPlanSessionTable.id, sessionId));

    return { ...row, ...(await planSessionCompletionOf(sessionId)) };
  }

  it('should complete a Session started in a walk-in Visit when the Visit completes', async () => {
    const { visitId, sessionId } = await startWalkInSession();
    await visitRepository.startConsultation(visitId, tenantA);

    const completed = await visitRepository.completeVisit(visitId, tenantA);
    if (completed.outcome !== 'updated') throw new Error(completed.outcome);

    expect(await startedStateOf(sessionId)).toMatchObject({
      startedVisitId: visitId,
      completionStatus: 'COMPLETED',
      completionSource: 'VISIT',
      completedVisitId: visitId,
      completedAt: completed.data.completedAt,
    });
  });

  it('should return a started Session to pending when the Visit is cancelled', async () => {
    const { visitId, sessionId } = await startWalkInSession();

    await visitRepository.cancelVisit(visitId, tenantA, 'Patient left before treatment.');

    expect(await startedStateOf(sessionId)).toMatchObject({
      startedAt: null,
      startedVisitId: null,
      completionStatus: 'PENDING',
    });
  });

  it('should return a started Session to pending when the Visit is deleted', async () => {
    const { visitId, sessionId } = await startWalkInSession();

    await visitRepository.deleteVisit(visitId, tenantA);

    expect(await startedStateOf(sessionId)).toMatchObject({
      startedVisitId: null,
      completionStatus: 'PENDING',
    });
  });
});

describe('Visit repository legacy Visit number', () => {
  let fixtures: TenantFixtures;

  beforeEach(async () => {
    mrnSequence = 0;
    fixtures = await createTenantFixtures(tenantA);
  });

  async function checkIn(remarks: string, legacyVisitNumber: string | null = null) {
    const created = await visitRepository.checkInVisit(checkInData(tenantA, fixtures, { remarks }));
    if (!created.success) throw new Error(created.outcome);
    await db
      .update(visitTable)
      .set({ legacyVisitNumber, status: 'COMPLETED' })
      .where(eq(visitTable.id, created.data.id));
    return created.data.id;
  }

  async function executeMigration() {
    const migration = await readFile(
      new URL('../../../../../db/drizzle/0074_visit_legacy_visit_number.sql', import.meta.url),
      'utf8'
    );

    for (const statement of migration.split('--> statement-breakpoint')) {
      if (statement.trim()) await db.execute(sql.raw(statement));
    }
  }

  it('should leave the legacy Visit number empty for a Visit checked in here', async () => {
    const created = await visitRepository.checkInVisit(checkInData(tenantA, fixtures));
    if (!created.success) throw new Error(created.outcome);

    expect(created.data.legacyVisitNumber).toBeNull();
  });

  it('should return the legacy Visit number of an imported Visit', async () => {
    const id = await checkIn('Imported', '1453');

    await expect(visitRepository.getVisitById(id, tenantA)).resolves.toMatchObject({
      legacyVisitNumber: '1453',
    });
  });

  it.each([
    { from: 'registered in the EMR', mrn: 'MRN-1001', sourceId: null, isLegacy: false },
    {
      from: 'imported without a Source System link',
      mrn: 'DM1024',
      sourceId: null,
      isLegacy: true,
    },
    { from: 'synced from the Source System', mrn: 'DM1024', sourceId: 4512, isLegacy: true },
    { from: 'synced with a generated-form MRN', mrn: 'MRN-1001', sourceId: 4512, isLegacy: true },
  ])(
    'should return isLegacy $isLegacy for a Patient $from',
    async ({ mrn, sourceId, isLegacy }) => {
      const created = await visitRepository.checkInVisit(checkInData(tenantA, fixtures));
      if (!created.success) throw new Error(created.outcome);
      await db
        .update(patientTable)
        .set({ mrn, sourceId })
        .where(eq(patientTable.id, fixtures.patientId));

      await expect(visitRepository.getVisitById(created.data.id, tenantA)).resolves.toMatchObject({
        patient: { mrn, isLegacy },
      });
    }
  );

  it('should backfill the legacy Visit number from imported remarks idempotently', async () => {
    const imported = await checkIn('Source visit 1453. Treatments: DAMC325 s1 completed');
    const bare = await checkIn('Source visit 1465');
    const local = await checkIn('Referred by GP; see Source visit 9 notes');
    const kept = await checkIn('Source visit 2001', '1999');

    await executeMigration();
    await executeMigration();

    const numbers = await Promise.all(
      [imported, bare, local, kept].map(async (id) => {
        const visit = await visitRepository.getVisitById(id, tenantA);
        return visit?.legacyVisitNumber;
      })
    );
    expect(numbers).toEqual(['1453', '1465', null, '1999']);
  });
});
