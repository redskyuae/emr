import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { db } from '@/app/db';
import {
  appointment as appointmentTable,
  appointmentBookingNumberCounter as appointmentBookingNumberCounterTable,
} from '@/app/db/schema/appointment';
import { appointmentCancelledReason as appointmentCancelledReasonTable } from '@/app/db/schema/appointment-cancelled-reason';
import { appointmentMode as appointmentModeTable } from '@/app/db/schema/appointment-mode';
import { appointmentReason as appointmentReasonTable } from '@/app/db/schema/appointment-reason';
import { appointmentStatus as appointmentStatusTable } from '@/app/db/schema/appointment-status';
import { appointmentType as appointmentTypeTable } from '@/app/db/schema/appointment-type';
import { organization, user } from '@/app/db/schema/auth';
import { doctor as doctorTable } from '@/app/db/schema/doctor';
import { doctorRota as doctorRotaTable } from '@/app/db/schema/doctor-rota';
import {
  doctorSchedule as doctorScheduleTable,
  doctorScheduleRota as doctorScheduleRotaTable,
} from '@/app/db/schema/doctor-schedule';
import { patient as patientTable } from '@/app/db/schema/patient';
import { room as roomTable } from '@/app/db/schema/room';
import { roomType as roomTypeTable } from '@/app/db/schema/room-type';
import { staffProfile as staffProfileTable } from '@/app/db/schema/staff-profile';
import { therapist as therapistTable } from '@/app/db/schema/therapist';
import { therapistSkill as therapistSkillTable } from '@/app/db/schema/therapist-skill';
import { therapistSkillAssignment as therapistSkillAssignmentTable } from '@/app/db/schema/therapist-skill-assignment';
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
import { visitRepository } from '../../visit/repository/visit-repository';
import { patientTreatmentPlanRepository } from '../../patient-treatment-plan/repository/patient-treatment-plan-repository';
import { cycleDayOf } from '@/lib/doctor-roster';
import { doctorCustomScheduleRepository } from '../../doctor-custom-schedule/repository/doctor-custom-schedule-repository';
import type { ValidatedCreateAppointmentData } from '../schemas/appointment-schema';
import { appointmentRepository } from './appointment-repository';

let sequence = 0;

async function createFixtures() {
  sequence += 1;
  const tenantId = `appointment-tenant-${sequence}`;
  const doctorUserId = `${tenantId}-doctor-user`;
  const therapistUserId = `${tenantId}-therapist-user`;

  await db.insert(organization).values({
    id: tenantId,
    name: `Appointment Hospital ${sequence}`,
    slug: `appointment-hospital-${sequence}`,
    createdAt: new Date(),
    metadata: JSON.stringify({ isActive: true, timeZone: 'Asia/Kolkata' }),
  });
  await db.insert(user).values({
    id: doctorUserId,
    name: 'Dr. Meera Iyer',
    email: `${doctorUserId}@example.com`,
  });
  await db.insert(user).values({
    id: therapistUserId,
    name: 'Leela Krishnan',
    email: `${therapistUserId}@example.com`,
  });
  await db.insert(staffProfileTable).values({ tenantId, userId: therapistUserId });
  const [therapist] = await db
    .insert(therapistTable)
    .values({ tenantId, userId: therapistUserId, isActive: true })
    .returning({ id: therapistTable.id });

  const [specialty] = await db
    .insert(specialtyTable)
    .values({ tenantId, name: 'Cardiology', code: `CARD${sequence}` })
    .returning({ id: specialtyTable.id });
  const [doctor] = await db
    .insert(doctorTable)
    .values({
      tenantId,
      userId: doctorUserId,
      specialtyId: specialty.id,
      registrationNumber: `REG-${sequence}`,
      isActive: true,
    })
    .returning({ id: doctorTable.id });
  const [rota] = await db
    .insert(doctorRotaTable)
    .values({
      tenantId,
      name: 'Morning Rota',
      fromTime: '09:00',
      toTime: '10:00',
      isActive: true,
    })
    .returning({ id: doctorRotaTable.id });
  const [schedule] = await db
    .insert(doctorScheduleTable)
    .values({
      tenantId,
      doctorId: doctor.id,
      slotFromDate: '2099-12-31',
      slotToDate: '2099-12-31',
      slotDurationMinutes: 15,
      isActive: true,
    })
    .returning({ id: doctorScheduleTable.id });
  await db.insert(doctorScheduleRotaTable).values({
    tenantId,
    doctorScheduleId: schedule.id,
    doctorRotaId: rota.id,
  });

  const [mode] = await db
    .insert(appointmentModeTable)
    .values({ tenantId, name: 'In-person', code: 'INP' })
    .returning({ id: appointmentModeTable.id });
  const [type] = await db
    .insert(appointmentTypeTable)
    .values({ tenantId, name: 'Consultation', code: 'CONS' })
    .returning({ id: appointmentTypeTable.id });
  const [reason] = await db
    .insert(appointmentReasonTable)
    .values({ tenantId, name: 'Follow-up', code: 'FUP' })
    .returning({ id: appointmentReasonTable.id });
  const [roomType] = await db
    .insert(roomTypeTable)
    .values({ tenantId, name: 'Therapy Room', code: `TR${sequence}`, color: '#2563EB' })
    .returning({ id: roomTypeTable.id });
  const [room] = await db
    .insert(roomTable)
    .values({ tenantId, roomTypeId: roomType.id, roomNumber: `R-${sequence}` })
    .returning({ id: roomTable.id });
  const [scheduledStatus] = await db
    .insert(appointmentStatusTable)
    .values({
      tenantId,
      name: 'Scheduled',
      code: 'SCH',
      category: 'SCHEDULED',
      isSystem: true,
    })
    .returning({ id: appointmentStatusTable.id });
  const [confirmedStatus] = await db
    .insert(appointmentStatusTable)
    .values({
      tenantId,
      name: 'Confirmed',
      code: 'CNF',
      category: 'CONFIRMED',
      isSystem: true,
    })
    .returning({ id: appointmentStatusTable.id });
  await db.insert(appointmentStatusTable).values({
    tenantId,
    name: 'Checked In',
    code: 'CHK',
    category: 'CHECKED_IN',
    isSystem: true,
  });
  const [cancelledStatus] = await db
    .insert(appointmentStatusTable)
    .values({
      tenantId,
      name: 'Cancelled',
      code: 'CAN',
      category: 'CANCELLED',
      isSystem: true,
    })
    .returning({ id: appointmentStatusTable.id });
  const [cancellationReason] = await db
    .insert(appointmentCancelledReasonTable)
    .values({
      tenantId,
      name: 'Patient Request',
      code: 'PATR',
      description: 'Cancelled at the Patient request',
    })
    .returning({ id: appointmentCancelledReasonTable.id });
  const [visitType] = await db
    .insert(visitTypeTable)
    .values({ tenantId, name: 'Outpatient', code: 'OPD' })
    .returning({ id: visitTypeTable.id });
  const [patient] = await db
    .insert(patientTable)
    .values({
      tenantId,
      mrn: `MRN-${sequence}`,
      firstName: 'Asha',
      lastName: 'Rao',
      gender: 'female',
      dateOfBirth: '1990-05-14',
      phone: `98765432${String(sequence).padStart(2, '0')}`,
      registrationStatus: 'registered',
      isActive: true,
    })
    .returning({ id: patientTable.id, phone: patientTable.phone });

  const [treatment] = await db
    .insert(treatmentTable)
    .values({
      tenantId,
      name: 'Abhyanga wellness programme',
      code: `TRT${sequence}`,
      durationMinutes: 60,
      setupMinutes: 10,
      cleaningMinutes: 5,
    })
    .returning({ id: treatmentTable.id });
  const [session] = await db
    .insert(treatmentSessionTable)
    .values({
      tenantId,
      treatmentId: treatment.id,
      sessionNumber: 1,
      label: 'Session 1 of 1 · Abhyanga',
      procedure: 'Abhyanga',
      durationMinutes: 60,
      setupMinutes: 10,
      cleaningMinutes: 5,
    })
    .returning({ id: treatmentSessionTable.id });

  return {
    tenantId,
    doctorId: doctor.id,
    roomId: room.id,
    therapistId: therapist.id,
    rotaId: rota.id,
    mode,
    type,
    reason,
    visitType,
    scheduledStatus,
    confirmedStatus,
    cancelledStatus,
    cancellationReason,
    patient,
    treatmentId: treatment.id,
    treatmentSessionId: session.id,
  };
}

function appointmentData(
  fixtures: Awaited<ReturnType<typeof createFixtures>>,
  overrides: Partial<Extract<ValidatedCreateAppointmentData, { bookingPath: 'CONSULTATION' }>> = {}
): Extract<ValidatedCreateAppointmentData, { bookingPath: 'CONSULTATION' }> {
  return {
    bookingPath: 'CONSULTATION',
    tenantId: fixtures.tenantId,
    timeZone: 'Asia/Kolkata',
    doctorId: fixtures.doctorId,
    appointmentModeId: fixtures.mode.id,
    appointmentTypeId: fixtures.type.id,
    appointmentReasonId: fixtures.reason.id,
    patientId: fixtures.patient.id,
    slotDate: '2099-12-31',
    doctorRotaId: fixtures.rotaId,
    slotTimes: ['09:00', '09:15'],
    remarks: undefined,
    ...overrides,
  };
}

async function createExistingPlan(
  fixtures: Awaited<ReturnType<typeof createFixtures>>,
  patientId = fixtures.patient.id
) {
  const [plan] = await db
    .insert(patientTreatmentPlanTable)
    .values({
      tenantId: fixtures.tenantId,
      patientId,
      treatmentId: fixtures.treatmentId,
      treatmentName: 'Abhyanga wellness programme',
      treatmentCode: `TRT${sequence}`,
      sessionStructure: 'SEQUENCED',
      totalSessions: 1,
    })
    .returning({ id: patientTreatmentPlanTable.id });
  const [session] = await db
    .insert(patientTreatmentPlanSessionTable)
    .values({
      tenantId: fixtures.tenantId,
      patientTreatmentPlanId: plan.id,
      treatmentSessionId: fixtures.treatmentSessionId,
      sessionNumber: 1,
      label: 'Session 1 of 1 · Abhyanga',
      procedure: 'Abhyanga',
      durationMinutes: 60,
      setupMinutes: 10,
      cleaningMinutes: 5,
    })
    .returning({ id: patientTreatmentPlanSessionTable.id });

  return { planId: plan.id, sessionId: session.id };
}

async function createAdditionalPatient(fixtures: Awaited<ReturnType<typeof createFixtures>>) {
  const [patient] = await db
    .insert(patientTable)
    .values({
      tenantId: fixtures.tenantId,
      mrn: `MRN-ADDITIONAL-${sequence}`,
      firstName: 'Nila',
      lastName: 'Shah',
      phone: `97765432${String(sequence).padStart(2, '0')}`,
      registrationStatus: 'registered',
      isActive: true,
    })
    .returning({ id: patientTable.id });

  return patient;
}

async function createRepeatableTreatment(
  fixtures: Awaited<ReturnType<typeof createFixtures>>,
  code: string
) {
  const [treatment] = await db
    .insert(treatmentTable)
    .values({
      tenantId: fixtures.tenantId,
      name: `Repeatable ${code}`,
      code,
      sessionStructure: 'REPEATABLE',
    })
    .returning({ id: treatmentTable.id });
  const [template] = await db
    .insert(treatmentSessionTable)
    .values({
      tenantId: fixtures.tenantId,
      treatmentId: treatment.id,
      sessionNumber: 1,
      label: 'Repeatable Session',
      procedure: 'Repeatable Procedure',
      durationMinutes: 45,
    })
    .returning({ id: treatmentSessionTable.id });

  return { treatmentId: treatment.id, templateId: template.id };
}

async function createTherapistSkill(tenantId: string, name: string) {
  const [skill] = await db
    .insert(therapistSkillTable)
    .values({ name, tenantId })
    .returning({ id: therapistSkillTable.id });
  return skill.id;
}

function procedureData(
  fixtures: Awaited<ReturnType<typeof createFixtures>>,
  plan: Awaited<ReturnType<typeof createExistingPlan>>,
  overrides: Partial<
    Pick<
      Extract<ValidatedCreateAppointmentData, { bookingPath: 'PROCEDURE' }>,
      'patientId' | 'doctorId' | 'slotDate' | 'startTime' | 'endTime' | 'remarks'
    >
  > = {}
): Extract<ValidatedCreateAppointmentData, { bookingPath: 'PROCEDURE' }> {
  return {
    tenantId: fixtures.tenantId,
    timeZone: 'Asia/Kolkata',
    bookingPath: 'PROCEDURE',
    patientId: fixtures.patient.id,
    roomId: fixtures.roomId,
    therapistId: fixtures.therapistId,
    slotDate: '2099-12-31',
    startTime: '10:00',
    endTime: '11:00',
    patientTreatmentPlanId: plan.planId,
    patientTreatmentPlanSessionId: plan.sessionId,
    remarks: undefined,
    ...overrides,
  };
}

describe('Appointment repository', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should cancel an Appointment, release slots, and retain its historical reason', async () => {
    const fixtures = await createFixtures();
    const created = await appointmentRepository.createAppointment(appointmentData(fixtures));
    if (!created.success) throw new Error('appointment creation failed');

    const result = await appointmentRepository.cancelAppointment({
      id: created.data.id,
      tenantId: fixtures.tenantId,
      appointmentCancelledReasonId: fixtures.cancellationReason.id,
    });

    expect(result).toMatchObject({
      success: true,
      data: {
        id: created.data.id,
        bookingNumber: created.data.bookingNumber,
        cancelledAt: expect.any(Date),
        appointmentStatus: { category: 'cancelled' },
        appointmentCancelledReason: {
          id: fixtures.cancellationReason.id,
          name: 'Patient Request',
          code: 'PATR',
        },
        slots: [],
      },
    });
    await expect(
      appointmentRepository.getReservedSlotTimes(
        fixtures.tenantId,
        fixtures.doctorId,
        '2099-12-31',
        ['09:00', '09:15']
      )
    ).resolves.toEqual([]);

    await db
      .update(appointmentCancelledReasonTable)
      .set({ isDeleted: true, deletedOn: new Date() })
      .where(eq(appointmentCancelledReasonTable.id, fixtures.cancellationReason.id));
    await expect(
      appointmentRepository.getAppointmentById(created.data.id, fixtures.tenantId)
    ).resolves.toMatchObject({
      appointmentCancelledReason: { name: 'Patient Request' },
    });
    await expect(
      appointmentRepository.cancelAppointment({
        id: created.data.id,
        tenantId: fixtures.tenantId,
        appointmentCancelledReasonId: fixtures.cancellationReason.id,
      })
    ).resolves.toEqual({ success: false, outcome: 'ineligible' });
  });

  it('should not cancel an Appointment belonging to another Tenant', async () => {
    const fixtures = await createFixtures();
    const other = await createFixtures();
    const created = await appointmentRepository.createAppointment(appointmentData(fixtures));
    if (!created.success) throw new Error('appointment creation failed');

    await expect(
      appointmentRepository.cancelAppointment({
        id: created.data.id,
        tenantId: other.tenantId,
        appointmentCancelledReasonId: other.cancellationReason.id,
      })
    ).resolves.toEqual({ success: false, outcome: 'not-found' });
  });

  it('should cancel a Confirmed Appointment', async () => {
    const fixtures = await createFixtures();
    const created = await appointmentRepository.createAppointment(appointmentData(fixtures));
    if (!created.success) throw new Error('appointment creation failed');

    await db
      .update(appointmentTable)
      .set({ appointmentStatusId: fixtures.confirmedStatus.id })
      .where(eq(appointmentTable.id, created.data.id));

    await expect(
      appointmentRepository.cancelAppointment({
        id: created.data.id,
        tenantId: fixtures.tenantId,
        appointmentCancelledReasonId: fixtures.cancellationReason.id,
      })
    ).resolves.toMatchObject({
      success: true,
      data: { appointmentStatus: { category: 'cancelled' } },
    });
  });

  it('should preserve the Appointment and reservations when the reason belongs to another Tenant', async () => {
    const fixtures = await createFixtures();
    const other = await createFixtures();
    const created = await appointmentRepository.createAppointment(appointmentData(fixtures));
    if (!created.success) throw new Error('appointment creation failed');

    await expect(
      appointmentRepository.cancelAppointment({
        id: created.data.id,
        tenantId: fixtures.tenantId,
        appointmentCancelledReasonId: other.cancellationReason.id,
      })
    ).resolves.toEqual({ success: false, outcome: 'invalid-reason' });

    await expect(
      appointmentRepository.getAppointmentById(created.data.id, fixtures.tenantId)
    ).resolves.toMatchObject({
      cancelledAt: null,
      appointmentCancelledReason: null,
      appointmentStatus: { category: 'scheduled' },
      slots: [{ slotTime: '09:00' }, { slotTime: '09:15' }],
    });
  });

  it('should preserve the Appointment and reservations when its cancellation reason was deleted', async () => {
    const fixtures = await createFixtures();
    const created = await appointmentRepository.createAppointment(appointmentData(fixtures));
    if (!created.success) throw new Error('appointment creation failed');

    await db
      .update(appointmentCancelledReasonTable)
      .set({ isDeleted: true, deletedOn: new Date() })
      .where(eq(appointmentCancelledReasonTable.id, fixtures.cancellationReason.id));

    await expect(
      appointmentRepository.cancelAppointment({
        id: created.data.id,
        tenantId: fixtures.tenantId,
        appointmentCancelledReasonId: fixtures.cancellationReason.id,
      })
    ).resolves.toEqual({ success: false, outcome: 'invalid-reason' });

    await expect(
      appointmentRepository.getAppointmentById(created.data.id, fixtures.tenantId)
    ).resolves.toMatchObject({
      cancelledAt: null,
      appointmentCancelledReason: null,
      appointmentStatus: { category: 'scheduled' },
      slots: [{ slotTime: '09:00' }, { slotTime: '09:15' }],
    });
  });

  it('should allow exactly one of cancellation and Check-in to commit', async () => {
    const fixtures = await createFixtures();
    const created = await appointmentRepository.createAppointment(appointmentData(fixtures));
    if (!created.success) throw new Error('appointment creation failed');

    const [cancellation, checkIn] = await Promise.all([
      appointmentRepository.cancelAppointment({
        id: created.data.id,
        tenantId: fixtures.tenantId,
        appointmentCancelledReasonId: fixtures.cancellationReason.id,
      }),
      visitRepository.checkInVisit({
        tenantId: fixtures.tenantId,
        appointmentId: created.data.id,
        patientId: fixtures.patient.id,
        doctorId: fixtures.doctorId,
        visitTypeId: fixtures.visitType.id,
        visitDate: '2099-12-31',
      }),
    ]);

    expect(Number(cancellation.success) + Number(checkIn.success)).toBe(1);

    const appointment = await appointmentRepository.getAppointmentById(
      created.data.id,
      fixtures.tenantId
    );

    if (cancellation.success) {
      expect(checkIn).toEqual({ success: false, outcome: 'appointment-ineligible' });
      expect(appointment).toMatchObject({
        cancelledAt: expect.any(Date),
        appointmentStatus: { category: 'cancelled' },
      });
    } else {
      expect(cancellation).toEqual({ success: false, outcome: 'ineligible' });
      expect(checkIn).toMatchObject({ success: true });
      expect(appointment).toMatchObject({
        cancelledAt: null,
        appointmentStatus: { category: 'checked_in' },
      });
    }
  });

  it('should reschedule a Consultation while preserving its identity and releasing old slots', async () => {
    const fixtures = await createFixtures();
    const created = await appointmentRepository.createAppointment(appointmentData(fixtures));
    if (!created.success) throw new Error('appointment creation failed');

    const result = await appointmentRepository.rescheduleAppointment({
      id: created.data.id,
      tenantId: fixtures.tenantId,
      timeZone: 'Asia/Kolkata',
      bookingPath: 'CONSULTATION',
      rescheduleReason: 'Patient requested a later time',
      doctorId: fixtures.doctorId,
      slotDate: '2099-12-31',
      doctorRotaId: fixtures.rotaId,
      slotTimes: ['09:30', '09:45'],
    });

    expect(result).toMatchObject({
      success: true,
      data: {
        id: created.data.id,
        bookingNumber: created.data.bookingNumber,
        doctorRotaId: fixtures.rotaId,
        startTime: '09:30',
        endTime: '10:00',
        rescheduleReason: 'Patient requested a later time',
        appointmentStatus: { category: 'scheduled' },
        slots: [
          { slotTime: '09:30', status: 'Booked' },
          { slotTime: '09:45', status: 'Booked' },
        ],
      },
    });
    await expect(
      appointmentRepository.getReservedSlotTimes(
        fixtures.tenantId,
        fixtures.doctorId,
        '2099-12-31',
        ['09:00', '09:15']
      )
    ).resolves.toEqual([]);
  });

  it('should reschedule a Procedure without changing its Doctor assignment', async () => {
    const fixtures = await createFixtures();
    const plan = await createExistingPlan(fixtures);
    const created = await appointmentRepository.createAppointment({
      tenantId: fixtures.tenantId,
      timeZone: 'Asia/Kolkata',
      bookingPath: 'PROCEDURE',
      patientId: fixtures.patient.id,
      doctorId: fixtures.doctorId,
      slotDate: '2099-12-31',
      startTime: '10:00',
      endTime: '11:00',
      roomId: fixtures.roomId,
      therapistId: fixtures.therapistId,
      patientTreatmentPlanId: plan.planId,
      patientTreatmentPlanSessionId: plan.sessionId,
      remarks: undefined,
    });
    if (!created.success) throw new Error('appointment creation failed');

    const result = await appointmentRepository.rescheduleAppointment({
      id: created.data.id,
      tenantId: fixtures.tenantId,
      timeZone: 'Asia/Kolkata',
      bookingPath: 'PROCEDURE',
      rescheduleReason: 'Therapist is unavailable',
      slotDate: '2099-12-31',
      startTime: '12:00',
      endTime: '13:15',
    });

    expect(result).toMatchObject({
      success: true,
      data: {
        id: created.data.id,
        bookingNumber: created.data.bookingNumber,
        doctor: { id: fixtures.doctorId },
        startTime: '12:00',
        endTime: '13:15',
        rescheduleReason: 'Therapist is unavailable',
        slots: [],
      },
    });
  });

  it('should not reschedule an Appointment belonging to another Tenant', async () => {
    const fixtures = await createFixtures();
    const other = await createFixtures();
    const created = await appointmentRepository.createAppointment(appointmentData(fixtures));
    if (!created.success) throw new Error('appointment creation failed');

    await expect(
      appointmentRepository.rescheduleAppointment({
        id: created.data.id,
        tenantId: other.tenantId,
        timeZone: 'Asia/Kolkata',
        bookingPath: 'CONSULTATION',
        rescheduleReason: 'Patient requested a later time',
        doctorId: other.doctorId,
        slotDate: '2099-12-31',
        doctorRotaId: other.rotaId,
        slotTimes: ['09:30'],
      })
    ).resolves.toEqual({ success: false, outcome: 'not-found' });
  });

  it('should create an appointment for an existing patient with consecutive slots', async () => {
    const fixtures = await createFixtures();

    const result = await appointmentRepository.createAppointment(appointmentData(fixtures));

    expect(result).toMatchObject({
      success: true,
      data: {
        bookingNumber: 'APT-1001',
        doctorRotaId: fixtures.rotaId,
        slotDate: '31-12-2099',
        rotaName: 'Morning Rota',
        patient: { id: fixtures.patient.id, registrationStatus: 'registered' },
        doctor: { id: fixtures.doctorId, name: 'Dr. Meera Iyer' },
        appointmentStatus: { category: 'scheduled' },
        slots: [
          { slotTime: '09:00', status: 'Booked' },
          { slotTime: '09:15', status: 'Booked' },
        ],
      },
    });
  });

  it('should create a Procedure with Doctor N/A without reserving Doctor slots', async () => {
    const fixtures = await createFixtures();
    const plan = await createExistingPlan(fixtures);

    const result = await appointmentRepository.createAppointment({
      tenantId: fixtures.tenantId,
      timeZone: 'Asia/Kolkata',
      bookingPath: 'PROCEDURE',
      patientId: fixtures.patient.id,
      slotDate: '2099-12-31',
      startTime: '10:00',
      endTime: '11:15',
      roomId: fixtures.roomId,
      therapistId: fixtures.therapistId,
      patientTreatmentPlanId: plan.planId,
      patientTreatmentPlanSessionId: plan.sessionId,
      remarks: undefined,
    });

    expect(result).toMatchObject({
      success: true,
      data: {
        bookingPath: 'PROCEDURE',
        doctor: null,
        roomId: fixtures.roomId,
        therapist: { id: fixtures.therapistId, name: 'Leela Krishnan' },
        rotaName: null,
        startTime: '10:00',
        endTime: '11:15',
        appointmentMode: null,
        appointmentType: null,
        appointmentReason: null,
        slots: [],
        treatment: { id: fixtures.treatmentId, code: `TRT${sequence}` },
        treatmentSession: { id: fixtures.treatmentSessionId, sessionNumber: 1 },
      },
    });
    if (!result.success) throw new Error('appointment creation failed');

    await expect(
      db
        .select({ id: patientTreatmentPlanSessionReservationTable.id })
        .from(patientTreatmentPlanSessionReservationTable)
        .where(
          and(
            eq(patientTreatmentPlanSessionReservationTable.tenantId, fixtures.tenantId),
            eq(patientTreatmentPlanSessionReservationTable.appointmentId, result.data.id),
            eq(patientTreatmentPlanSessionReservationTable.isDeleted, false)
          )
        )
    ).resolves.toHaveLength(1);
  });

  it('should report only overlapping active Procedure resources as unavailable', async () => {
    const fixtures = await createFixtures();
    const plan = await createExistingPlan(fixtures);
    const created = await appointmentRepository.createAppointment(procedureData(fixtures, plan));
    if (!created.success) throw new Error('appointment creation failed');

    await expect(
      appointmentRepository.getUnavailableProcedureResources({
        tenantId: fixtures.tenantId,
        slotDate: '2099-12-31',
        startTime: '10:30',
        endTime: '11:30',
      })
    ).resolves.toEqual({
      roomIds: [fixtures.roomId],
      therapistIds: [fixtures.therapistId],
      patientUnavailable: false,
    });

    await expect(
      appointmentRepository.getUnavailableProcedureResources({
        tenantId: fixtures.tenantId,
        slotDate: '2099-12-31',
        startTime: '11:00',
        endTime: '12:00',
      })
    ).resolves.toEqual({ roomIds: [], therapistIds: [], patientUnavailable: false });

    await appointmentRepository.cancelAppointment({
      id: created.data.id,
      tenantId: fixtures.tenantId,
      appointmentCancelledReasonId: fixtures.cancellationReason.id,
    });

    await expect(
      appointmentRepository.getUnavailableProcedureResources({
        tenantId: fixtures.tenantId,
        slotDate: '2099-12-31',
        startTime: '10:30',
        endTime: '11:30',
      })
    ).resolves.toEqual({ roomIds: [], therapistIds: [], patientUnavailable: false });
  });

  it('should block an overlapping Patient even when a legacy Appointment has no resources', async () => {
    const fixtures = await createFixtures();
    await db.insert(appointmentTable).values({
      tenantId: fixtures.tenantId,
      bookingPath: 'PROCEDURE',
      bookingNumber: `LEGACY-${sequence}`,
      patientId: fixtures.patient.id,
      appointmentStatusId: fixtures.scheduledStatus.id,
      slotDate: '2099-12-31',
      startTime: '10:00',
      endTime: '11:00',
    });

    await expect(
      appointmentRepository.getUnavailableProcedureResources({
        tenantId: fixtures.tenantId,
        patientId: fixtures.patient.id,
        slotDate: '2099-12-31',
        startTime: '10:30',
        endTime: '11:30',
      })
    ).resolves.toEqual({ roomIds: [], therapistIds: [], patientUnavailable: true });

    const plan = await createExistingPlan(fixtures);
    await expect(
      appointmentRepository.createAppointment(
        procedureData(fixtures, plan, { startTime: '10:30', endTime: '11:30' })
      )
    ).resolves.toEqual({ success: false, outcome: 'patient-unavailable' });
  });

  it('should reject an overlapping Procedure allocation during creation', async () => {
    const fixtures = await createFixtures();
    const firstPlan = await createExistingPlan(fixtures);
    const first = await appointmentRepository.createAppointment(procedureData(fixtures, firstPlan));
    if (!first.success) throw new Error('first appointment creation failed');

    const secondPatient = await createAdditionalPatient(fixtures);
    const secondPlan = await createExistingPlan(fixtures, secondPatient.id);

    await expect(
      appointmentRepository.createAppointment(
        procedureData(fixtures, secondPlan, {
          patientId: secondPatient.id,
          startTime: '10:30',
          endTime: '11:30',
        })
      )
    ).resolves.toEqual({ success: false, outcome: 'resource-unavailable' });
  });

  it('should reject rescheduling a Procedure onto an overlapping allocation', async () => {
    const fixtures = await createFixtures();
    const firstPlan = await createExistingPlan(fixtures);
    const first = await appointmentRepository.createAppointment(procedureData(fixtures, firstPlan));
    if (!first.success) throw new Error('first appointment creation failed');

    const secondPatient = await createAdditionalPatient(fixtures);
    const secondPlan = await createExistingPlan(fixtures, secondPatient.id);
    const second = await appointmentRepository.createAppointment(
      procedureData(fixtures, secondPlan, {
        patientId: secondPatient.id,
        startTime: '12:00',
        endTime: '13:00',
      })
    );
    if (!second.success) throw new Error('second appointment creation failed');

    await expect(
      appointmentRepository.rescheduleAppointment({
        id: first.data.id,
        tenantId: fixtures.tenantId,
        timeZone: 'Asia/Kolkata',
        bookingPath: 'PROCEDURE',
        rescheduleReason: 'Room maintenance is scheduled',
        slotDate: '2099-12-31',
        startTime: '12:30',
        endTime: '13:30',
      })
    ).resolves.toEqual({ success: false, outcome: 'resource-unavailable' });
  });

  it('should atomically create a Repeatable Plan, reserve Session 1, and create the Procedure', async () => {
    const fixtures = await createFixtures();
    const treatment = await createRepeatableTreatment(fixtures, `REP${sequence}`);

    const result = await appointmentRepository.createAppointment({
      tenantId: fixtures.tenantId,
      timeZone: 'Asia/Kolkata',
      bookingPath: 'PROCEDURE',
      patientId: fixtures.patient.id,
      slotDate: '2099-12-31',
      startTime: '10:00',
      endTime: '10:45',
      roomId: fixtures.roomId,
      therapistId: fixtures.therapistId,
      treatmentId: treatment.treatmentId,
      totalSessions: 3,
      remarks: undefined,
    });

    expect(result).toMatchObject({
      success: true,
      data: {
        treatment: { id: treatment.treatmentId },
        treatmentSession: { id: treatment.templateId, sessionNumber: 1 },
      },
    });
    if (!result.success) throw new Error('appointment creation failed');

    const [appointment] = await db
      .select({
        planId: appointmentTable.patientTreatmentPlanId,
        sessionId: appointmentTable.patientTreatmentPlanSessionId,
      })
      .from(appointmentTable)
      .where(eq(appointmentTable.id, result.data.id));
    const sessions = await db
      .select({
        id: patientTreatmentPlanSessionTable.id,
        sessionNumber: patientTreatmentPlanSessionTable.sessionNumber,
      })
      .from(patientTreatmentPlanSessionTable)
      .where(
        and(
          eq(patientTreatmentPlanSessionTable.tenantId, fixtures.tenantId),
          eq(patientTreatmentPlanSessionTable.patientTreatmentPlanId, appointment.planId!)
        )
      );
    const reservations = await db
      .select({
        appointmentId: patientTreatmentPlanSessionReservationTable.appointmentId,
        sessionId: patientTreatmentPlanSessionReservationTable.patientTreatmentPlanSessionId,
      })
      .from(patientTreatmentPlanSessionReservationTable)
      .where(
        and(
          eq(patientTreatmentPlanSessionReservationTable.tenantId, fixtures.tenantId),
          eq(patientTreatmentPlanSessionReservationTable.isDeleted, false)
        )
      );

    expect(sessions.map((session) => session.sessionNumber)).toEqual([1, 2, 3]);
    expect(appointment.sessionId).toBe(sessions[0].id);
    expect(reservations).toEqual([{ appointmentId: result.data.id, sessionId: sessions[0].id }]);
  });

  it('should create a Provisional Patient, catalogue Plan, and Procedure in one transaction', async () => {
    const fixtures = await createFixtures();
    const treatment = await createRepeatableTreatment(fixtures, `PROV${sequence}`);

    const result = await appointmentRepository.createAppointment({
      tenantId: fixtures.tenantId,
      timeZone: 'Asia/Kolkata',
      bookingPath: 'PROCEDURE',
      provisionalPatient: { firstName: 'Priya', lastName: 'Menon', phone: '9000000002' },
      slotDate: '2099-12-31',
      startTime: '10:00',
      endTime: '10:45',
      roomId: fixtures.roomId,
      therapistId: fixtures.therapistId,
      treatmentId: treatment.treatmentId,
      totalSessions: 3,
    });

    expect(result).toMatchObject({
      success: true,
      data: {
        patient: { firstName: 'Priya', registrationStatus: 'provisional' },
        treatment: { id: treatment.treatmentId },
      },
    });
    if (!result.success) throw new Error('appointment creation failed');

    const [appointment] = await db
      .select({
        patientId: appointmentTable.patientId,
        planId: appointmentTable.patientTreatmentPlanId,
        sessionId: appointmentTable.patientTreatmentPlanSessionId,
      })
      .from(appointmentTable)
      .where(eq(appointmentTable.id, result.data.id));
    const [plan] = await db
      .select({ patientId: patientTreatmentPlanTable.patientId })
      .from(patientTreatmentPlanTable)
      .where(eq(patientTreatmentPlanTable.id, appointment.planId!));
    const [reservation] = await db
      .select({ appointmentId: patientTreatmentPlanSessionReservationTable.appointmentId })
      .from(patientTreatmentPlanSessionReservationTable)
      .where(
        eq(
          patientTreatmentPlanSessionReservationTable.patientTreatmentPlanSessionId,
          appointment.sessionId!
        )
      );

    expect(plan.patientId).toBe(appointment.patientId);
    expect(reservation.appointmentId).toBe(result.data.id);
  });

  it('should create a catalogue Plan when a Patient already has a current Plan', async () => {
    const fixtures = await createFixtures();
    await createExistingPlan(fixtures);
    const treatment = await createRepeatableTreatment(fixtures, `BLOCK${sequence}`);

    const result = await appointmentRepository.createAppointment({
      tenantId: fixtures.tenantId,
      timeZone: 'Asia/Kolkata',
      bookingPath: 'PROCEDURE',
      patientId: fixtures.patient.id,
      slotDate: '2099-12-31',
      startTime: '10:00',
      endTime: '10:45',
      roomId: fixtures.roomId,
      therapistId: fixtures.therapistId,
      treatmentId: treatment.treatmentId,
      totalSessions: 3,
      remarks: undefined,
    });

    expect(result).toMatchObject({ success: true });
  });

  it('should allow concurrent catalogue assignments when a Patient has current Plans', async () => {
    const fixtures = await createFixtures();
    await createExistingPlan(fixtures);
    const treatment = await createRepeatableTreatment(fixtures, `RACE${sequence}`);
    const request: Extract<ValidatedCreateAppointmentData, { bookingPath: 'PROCEDURE' }> = {
      tenantId: fixtures.tenantId,
      timeZone: 'Asia/Kolkata',
      bookingPath: 'PROCEDURE',
      patientId: fixtures.patient.id,
      slotDate: '2099-12-31',
      startTime: '10:00',
      endTime: '10:45',
      roomId: fixtures.roomId,
      therapistId: fixtures.therapistId,
      treatmentId: treatment.treatmentId,
      totalSessions: 3,
      remarks: undefined,
    };

    const results = await Promise.all([
      appointmentRepository.createAppointment(request),
      appointmentRepository.createAppointment({ ...request, startTime: '12:00', endTime: '12:45' }),
    ]);

    expect(results.filter((result) => result.success)).toHaveLength(2);
  });

  it('should create a Sequenced Plan from every template and reserve its lowest Session number', async () => {
    const fixtures = await createFixtures();
    const [secondTemplate] = await db
      .insert(treatmentSessionTable)
      .values({
        tenantId: fixtures.tenantId,
        treatmentId: fixtures.treatmentId,
        sessionNumber: 2,
        label: 'Session 2 of 2 · Swedana',
        procedure: 'Swedana',
        durationMinutes: 30,
      })
      .returning({ id: treatmentSessionTable.id });

    const result = await appointmentRepository.createAppointment({
      tenantId: fixtures.tenantId,
      timeZone: 'Asia/Kolkata',
      bookingPath: 'PROCEDURE',
      patientId: fixtures.patient.id,
      slotDate: '2099-12-31',
      startTime: '10:00',
      endTime: '11:00',
      roomId: fixtures.roomId,
      therapistId: fixtures.therapistId,
      treatmentId: fixtures.treatmentId,
      remarks: undefined,
    });

    expect(result).toMatchObject({ success: true });
    if (!result.success) throw new Error('appointment creation failed');

    const [appointment] = await db
      .select({
        planId: appointmentTable.patientTreatmentPlanId,
        sessionId: appointmentTable.patientTreatmentPlanSessionId,
      })
      .from(appointmentTable)
      .where(eq(appointmentTable.id, result.data.id));
    const sessions = await db
      .select({
        id: patientTreatmentPlanSessionTable.id,
        templateId: patientTreatmentPlanSessionTable.treatmentSessionId,
        sessionNumber: patientTreatmentPlanSessionTable.sessionNumber,
      })
      .from(patientTreatmentPlanSessionTable)
      .where(eq(patientTreatmentPlanSessionTable.patientTreatmentPlanId, appointment.planId!));

    expect(sessions).toEqual([
      { id: appointment.sessionId, templateId: fixtures.treatmentSessionId, sessionNumber: 1 },
      { id: expect.any(Number), templateId: secondTemplate.id, sessionNumber: 2 },
    ]);
  });

  it('should allow exactly one concurrent booking of the same Patient Treatment Plan Session', async () => {
    const fixtures = await createFixtures();
    const plan = await createExistingPlan(fixtures);

    const results = await Promise.all([
      appointmentRepository.createAppointment(procedureData(fixtures, plan)),
      appointmentRepository.createAppointment(
        procedureData(fixtures, plan, { startTime: '12:00', endTime: '13:00' })
      ),
    ]);

    expect(results.filter((result) => result.success)).toHaveLength(1);
    expect(results.filter((result) => !result.success)).toEqual([
      { success: false, outcome: 'plan-session-unavailable' },
    ]);
  });

  it('should reject a stopped Patient Treatment Plan', async () => {
    const stoppedFixtures = await createFixtures();
    const stoppedPlan = await createExistingPlan(stoppedFixtures);
    await db
      .update(patientTreatmentPlanTable)
      .set({ statusOverride: 'STOPPED' })
      .where(eq(patientTreatmentPlanTable.id, stoppedPlan.planId));

    await expect(
      appointmentRepository.createAppointment(procedureData(stoppedFixtures, stoppedPlan))
    ).resolves.toEqual({ success: false, outcome: 'plan-session-unavailable' });
  });

  it('should reject a completed Patient Treatment Plan Session', async () => {
    const completedFixtures = await createFixtures();
    const completedPlan = await createExistingPlan(completedFixtures);
    await db
      .update(patientTreatmentPlanSessionTable)
      .set({
        completionStatus: 'COMPLETED',
        completionSource: 'LEGACY_IMPORT',
        completedAt: new Date(),
      })
      .where(eq(patientTreatmentPlanSessionTable.id, completedPlan.sessionId));

    await expect(
      appointmentRepository.createAppointment(procedureData(completedFixtures, completedPlan))
    ).resolves.toEqual({ success: false, outcome: 'plan-session-unavailable' });
  });

  it('should reject a cross-Tenant Patient Treatment Plan selection', async () => {
    const fixtures = await createFixtures();
    const otherTenant = await createFixtures();
    const otherTenantPlan = await createExistingPlan(otherTenant);

    await expect(
      appointmentRepository.createAppointment(procedureData(fixtures, otherTenantPlan))
    ).resolves.toEqual({ success: false, outcome: 'plan-session-unavailable' });
  });

  it('should reject a Patient Treatment Plan belonging to another Patient', async () => {
    const fixtures = await createFixtures();
    const [otherPatient] = await db
      .insert(patientTable)
      .values({
        tenantId: fixtures.tenantId,
        mrn: `MRN-OTHER-${sequence}`,
        firstName: 'Anita',
        lastName: 'Rao',
        gender: 'female',
        dateOfBirth: '1988-01-02',
        phone: `90000000${String(sequence).padStart(2, '0')}`,
        registrationStatus: 'registered',
        isActive: true,
      })
      .returning({ id: patientTable.id });
    const ownPlan = await createExistingPlan(fixtures);

    await expect(
      appointmentRepository.createAppointment(
        procedureData(fixtures, ownPlan, { patientId: otherPatient.id })
      )
    ).resolves.toEqual({ success: false, outcome: 'plan-session-unavailable' });
  });

  it('should retain the Plan Session reservation on reschedule and release it on cancellation', async () => {
    const fixtures = await createFixtures();
    const plan = await createExistingPlan(fixtures);
    const created = await appointmentRepository.createAppointment(procedureData(fixtures, plan));
    if (!created.success) throw new Error('appointment creation failed');

    const rescheduled = await appointmentRepository.rescheduleAppointment({
      id: created.data.id,
      tenantId: fixtures.tenantId,
      timeZone: 'Asia/Kolkata',
      bookingPath: 'PROCEDURE',
      rescheduleReason: 'Patient requested a later time',
      slotDate: '2100-01-01',
      startTime: '12:00',
      endTime: '13:00',
    });

    expect(rescheduled).toMatchObject({
      success: true,
      data: {
        id: created.data.id,
        slotDate: '01-01-2100',
        startTime: '12:00',
        endTime: '13:00',
      },
    });

    const activeReservations = () =>
      db
        .select({ id: patientTreatmentPlanSessionReservationTable.id })
        .from(patientTreatmentPlanSessionReservationTable)
        .where(
          and(
            eq(patientTreatmentPlanSessionReservationTable.appointmentId, created.data.id),
            eq(patientTreatmentPlanSessionReservationTable.tenantId, fixtures.tenantId),
            eq(patientTreatmentPlanSessionReservationTable.isDeleted, false)
          )
        );

    await expect(activeReservations()).resolves.toHaveLength(1);
    await expect(
      appointmentRepository.cancelAppointment({
        id: created.data.id,
        tenantId: fixtures.tenantId,
        appointmentCancelledReasonId: fixtures.cancellationReason.id,
      })
    ).resolves.toMatchObject({ success: true });
    await expect(activeReservations()).resolves.toEqual([]);
    await expect(
      appointmentRepository.createAppointment(
        procedureData(fixtures, plan, { startTime: '14:00', endTime: '15:00' })
      )
    ).resolves.toMatchObject({ success: true });
  });

  it.each(['SCHEDULED', 'CONFIRMED', 'CHECKED_IN', 'COMPLETED'] as const)(
    'should retain a Plan Session reservation for %s status',
    async (statusCategory) => {
      const fixtures = await createFixtures();
      const plan = await createExistingPlan(fixtures);
      const created = await appointmentRepository.createAppointment(procedureData(fixtures, plan));
      if (!created.success) throw new Error('appointment creation failed');

      await db.transaction((tx) =>
        appointmentRepository.releasePlanSessionReservationForTerminalStatus(
          created.data.id,
          fixtures.tenantId,
          statusCategory,
          tx
        )
      );

      await expect(
        db
          .select({ id: patientTreatmentPlanSessionReservationTable.id })
          .from(patientTreatmentPlanSessionReservationTable)
          .where(
            and(
              eq(patientTreatmentPlanSessionReservationTable.appointmentId, created.data.id),
              eq(patientTreatmentPlanSessionReservationTable.tenantId, fixtures.tenantId),
              eq(patientTreatmentPlanSessionReservationTable.isDeleted, false)
            )
          )
      ).resolves.toHaveLength(1);
    }
  );

  it.each(['CANCELLED', 'NO_SHOW'] as const)(
    'should release a Plan Session reservation for %s status',
    async (statusCategory) => {
      const fixtures = await createFixtures();
      const plan = await createExistingPlan(fixtures);
      const created = await appointmentRepository.createAppointment(procedureData(fixtures, plan));
      if (!created.success) throw new Error('appointment creation failed');

      await db.transaction((tx) =>
        appointmentRepository.releasePlanSessionReservationForTerminalStatus(
          created.data.id,
          fixtures.tenantId,
          statusCategory,
          tx
        )
      );

      await expect(
        db
          .select({ id: patientTreatmentPlanSessionReservationTable.id })
          .from(patientTreatmentPlanSessionReservationTable)
          .where(
            and(
              eq(patientTreatmentPlanSessionReservationTable.appointmentId, created.data.id),
              eq(patientTreatmentPlanSessionReservationTable.tenantId, fixtures.tenantId),
              eq(patientTreatmentPlanSessionReservationTable.isDeleted, false)
            )
          )
      ).resolves.toEqual([]);
    }
  );

  it('should roll back a catalogue Plan, Sessions, reservation, Appointment, and counter on failure', async () => {
    const fixtures = await createFixtures();
    const treatment = await createRepeatableTreatment(fixtures, `ROLL${sequence}`);
    const reserveSession = patientTreatmentPlanRepository.reserveSession;
    let reservationInserted = false;
    vi.spyOn(patientTreatmentPlanRepository, 'reserveSession').mockImplementationOnce(
      async (...args) => {
        await reserveSession(...args);
        reservationInserted = true;
        throw new Error('Injected failure after reservation insertion');
      }
    );

    await expect(
      appointmentRepository.createAppointment({
        tenantId: fixtures.tenantId,
        timeZone: 'Asia/Kolkata',
        bookingPath: 'PROCEDURE',
        patientId: fixtures.patient.id,
        slotDate: '2099-12-31',
        startTime: '10:00',
        endTime: '10:45',
        roomId: fixtures.roomId,
        therapistId: fixtures.therapistId,
        treatmentId: treatment.treatmentId,
        totalSessions: 3,
        remarks: undefined,
      })
    ).rejects.toThrow('Injected failure after reservation insertion');
    expect(reservationInserted).toBe(true);

    await expect(
      db
        .select({ id: patientTreatmentPlanTable.id })
        .from(patientTreatmentPlanTable)
        .where(
          and(
            eq(patientTreatmentPlanTable.tenantId, fixtures.tenantId),
            eq(patientTreatmentPlanTable.treatmentId, treatment.treatmentId)
          )
        )
    ).resolves.toEqual([]);
    await expect(
      db
        .select({ id: patientTreatmentPlanSessionTable.id })
        .from(patientTreatmentPlanSessionTable)
        .where(eq(patientTreatmentPlanSessionTable.tenantId, fixtures.tenantId))
    ).resolves.toEqual([]);
    await expect(
      db
        .select({ id: patientTreatmentPlanSessionReservationTable.id })
        .from(patientTreatmentPlanSessionReservationTable)
        .where(eq(patientTreatmentPlanSessionReservationTable.tenantId, fixtures.tenantId))
    ).resolves.toEqual([]);
    await expect(
      db
        .select({ id: appointmentTable.id })
        .from(appointmentTable)
        .where(eq(appointmentTable.tenantId, fixtures.tenantId))
    ).resolves.toEqual([]);
    await expect(
      db
        .select({ lastNumber: appointmentBookingNumberCounterTable.lastNumber })
        .from(appointmentBookingNumberCounterTable)
        .where(eq(appointmentBookingNumberCounterTable.tenantId, fixtures.tenantId))
    ).resolves.toEqual([]);
  });

  it('should assign a Procedure Doctor without using a DoctorRota or reserving Doctor slots', async () => {
    const fixtures = await createFixtures();
    const plan = await createExistingPlan(fixtures);

    const result = await appointmentRepository.createAppointment({
      tenantId: fixtures.tenantId,
      timeZone: 'Asia/Kolkata',
      bookingPath: 'PROCEDURE',
      patientId: fixtures.patient.id,
      doctorId: fixtures.doctorId,
      slotDate: '2099-12-31',
      startTime: '12:00',
      endTime: '13:00',
      roomId: fixtures.roomId,
      therapistId: fixtures.therapistId,
      patientTreatmentPlanId: plan.planId,
      patientTreatmentPlanSessionId: plan.sessionId,
      remarks: undefined,
    });

    expect(result).toMatchObject({
      success: true,
      data: {
        bookingPath: 'PROCEDURE',
        doctor: { id: fixtures.doctorId },
        rotaName: null,
        startTime: '12:00',
        endTime: '13:00',
        slots: [],
      },
    });
  });

  it('should read a historical Procedure whose Patient Treatment Plan references are null', async () => {
    const fixtures = await createFixtures();
    const [scheduledStatus] = await db
      .select({ id: appointmentStatusTable.id })
      .from(appointmentStatusTable)
      .where(
        and(
          eq(appointmentStatusTable.tenantId, fixtures.tenantId),
          eq(appointmentStatusTable.category, 'SCHEDULED')
        )
      );
    const [historical] = await db
      .insert(appointmentTable)
      .values({
        tenantId: fixtures.tenantId,
        bookingPath: 'PROCEDURE',
        bookingNumber: 'APT-HISTORICAL',
        patientId: fixtures.patient.id,
        appointmentStatusId: scheduledStatus.id,
        treatmentId: fixtures.treatmentId,
        treatmentSessionId: fixtures.treatmentSessionId,
        patientTreatmentPlanId: null,
        patientTreatmentPlanSessionId: null,
        slotDate: '2099-12-31',
        startTime: '10:00',
        endTime: '11:00',
      })
      .returning({ id: appointmentTable.id });

    await expect(
      appointmentRepository.getAppointmentById(historical.id, fixtures.tenantId)
    ).resolves.toMatchObject({
      id: historical.id,
      treatment: { id: fixtures.treatmentId },
      treatmentSession: { id: fixtures.treatmentSessionId },
    });
  });

  it('should reject booking a slot already reserved for the doctor', async () => {
    const fixtures = await createFixtures();
    await appointmentRepository.createAppointment(appointmentData(fixtures));

    await expect(
      appointmentRepository.createAppointment(
        appointmentData(fixtures, { slotTimes: ['09:00'], remarks: 'Second attempt' })
      )
    ).resolves.toEqual({ success: false, outcome: 'slot-unavailable' });
  });

  it('should create a provisional patient when patientId is absent', async () => {
    const fixtures = await createFixtures();

    const result = await appointmentRepository.createAppointment(
      appointmentData(fixtures, {
        patientId: undefined,
        provisionalPatient: {
          race: 'asian',
          firstName: 'Priya',
          lastName: 'Menon',
          ethnicGroup: 'south-asian',
          phone: '9000000001',
          emergencyContactGender: 'female',
        },
        slotTimes: ['09:30'],
      })
    );

    expect(result).toMatchObject({
      success: true,
      data: {
        patient: {
          mrn: 'MRN-1001',
          firstName: 'Priya',
          lastName: 'Menon',
          phone: '9000000001',
          registrationStatus: 'provisional',
        },
      },
    });

    if (!result.success) {
      throw new Error('Expected provisional patient appointment creation to succeed');
    }

    const [patient] = await db
      .select({
        race: patientTable.race,
        ethnicGroup: patientTable.ethnicGroup,
        emergencyContactGender: patientTable.emergencyContactGender,
      })
      .from(patientTable)
      .where(eq(patientTable.id, result.data.patient.id))
      .limit(1);

    expect(patient).toEqual({
      race: 'asian',
      ethnicGroup: 'south-asian',
      emergencyContactGender: 'female',
    });
  });

  it('should give a provisional patient the next MRN that no Patient holds, deleted ones included', async () => {
    const fixtures = await createFixtures();
    await db.insert(patientTable).values({
      tenantId: fixtures.tenantId,
      mrn: 'mrn-1001',
      firstName: 'Ravi',
      lastName: 'Nair',
      phone: '9000000099',
      isDeleted: true,
    });

    const result = await appointmentRepository.createAppointment(
      appointmentData(fixtures, {
        patientId: undefined,
        provisionalPatient: { firstName: 'Priya', lastName: 'Menon', phone: '9000000001' },
        slotTimes: ['09:30'],
      })
    );

    if (!result.success) {
      throw new Error('Expected provisional patient appointment creation to succeed');
    }

    expect(result.data.patient).toMatchObject({
      mrn: 'MRN-1002',
      firstName: 'Priya',
      registrationStatus: 'provisional',
    });
    const [appointment] = await db
      .select({ patientId: appointmentTable.patientId })
      .from(appointmentTable)
      .where(eq(appointmentTable.id, result.data.id));
    expect(appointment.patientId).toBe(result.data.patient.id);
  });

  it('should return potential matches instead of auto-linking provisional patient details', async () => {
    const fixtures = await createFixtures();

    await expect(
      appointmentRepository.createAppointment(
        appointmentData(fixtures, {
          patientId: undefined,
          provisionalPatient: {
            firstName: ' Asha ',
            lastName: ' Rao ',
            phone: fixtures.patient.phone,
          },
        })
      )
    ).resolves.toMatchObject({
      success: false,
      outcome: 'potential-patient-match',
      patientMatches: [{ id: fixtures.patient.id, firstName: 'Asha', lastName: 'Rao' }],
    });
  });

  describe('booking for the current time', () => {
    // Fixture DoctorSlots run 09:00-10:00 on 31-12-2099 in 15-minute slots; the Tenant
    // time zone is Asia/Kolkata (UTC+05:30).
    function setTenantTime(time: string) {
      vi.setSystemTime(new Date(`2099-12-31T${time}:00+05:30`));
    }

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      setTenantTime('09:07');
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('should create a Consultation starting with the Doctor slot in progress', async () => {
      const fixtures = await createFixtures();

      await expect(
        appointmentRepository.createAppointment(
          appointmentData(fixtures, { slotTimes: ['09:00', '09:15'] })
        )
      ).resolves.toMatchObject({
        success: true,
        data: {
          slots: [
            { slotTime: '09:00', status: 'Booked' },
            { slotTime: '09:15', status: 'Booked' },
          ],
        },
      });
    });

    it('should reject a Consultation starting with a Doctor slot that has ended', async () => {
      const fixtures = await createFixtures();

      setTenantTime('09:20');
      await expect(
        appointmentRepository.createAppointment(
          appointmentData(fixtures, { slotTimes: ['09:00', '09:15'] })
        )
      ).resolves.toEqual({ success: false, outcome: 'slot-past' });

      setTenantTime('09:15');
      await expect(
        appointmentRepository.createAppointment(appointmentData(fixtures, { slotTimes: ['09:00'] }))
      ).resolves.toEqual({ success: false, outcome: 'slot-past' });
      await expect(
        appointmentRepository.createAppointment(appointmentData(fixtures, { slotTimes: ['09:15'] }))
      ).resolves.toMatchObject({ success: true, data: { slots: [{ slotTime: '09:15' }] } });
    });

    it('should create a Procedure only from the current 15-minute time slot onwards', async () => {
      const fixtures = await createFixtures();
      const plan = await createExistingPlan(fixtures);

      await expect(
        appointmentRepository.createAppointment(
          procedureData(fixtures, plan, { startTime: '08:45', endTime: '09:30' })
        )
      ).resolves.toEqual({ success: false, outcome: 'slot-past' });

      setTenantTime('09:15');
      await expect(
        appointmentRepository.createAppointment(
          procedureData(fixtures, plan, { startTime: '09:00', endTime: '09:45' })
        )
      ).resolves.toEqual({ success: false, outcome: 'slot-past' });

      setTenantTime('09:07');
      await expect(
        appointmentRepository.createAppointment(
          procedureData(fixtures, plan, { startTime: '09:00', endTime: '09:45' })
        )
      ).resolves.toMatchObject({ success: true, data: { startTime: '09:00', endTime: '09:45' } });
    });

    it('should reschedule a Consultation into a Doctor slot in progress or starting now, but not an ended one', async () => {
      const fixtures = await createFixtures();
      const created = await appointmentRepository.createAppointment(
        appointmentData(fixtures, { slotTimes: ['09:45'] })
      );
      if (!created.success) throw new Error('appointment creation failed');
      const reschedule = (slotTimes: string[]) =>
        appointmentRepository.rescheduleAppointment({
          id: created.data.id,
          tenantId: fixtures.tenantId,
          timeZone: 'Asia/Kolkata',
          bookingPath: 'CONSULTATION',
          rescheduleReason: 'Patient arrived early',
          doctorId: fixtures.doctorId,
          slotDate: '2099-12-31',
          doctorRotaId: fixtures.rotaId,
          slotTimes,
        });

      setTenantTime('09:20');
      await expect(reschedule(['09:00'])).resolves.toEqual({
        success: false,
        outcome: 'slot-past',
      });

      setTenantTime('09:15');
      await expect(reschedule(['09:00'])).resolves.toEqual({
        success: false,
        outcome: 'slot-past',
      });

      setTenantTime('09:07');
      await expect(reschedule(['09:00'])).resolves.toMatchObject({
        success: true,
        data: { slots: [{ slotTime: '09:00', status: 'Booked' }] },
      });

      setTenantTime('09:15');
      await expect(reschedule(['09:15'])).resolves.toMatchObject({
        success: true,
        data: { slots: [{ slotTime: '09:15', status: 'Booked' }] },
      });
    });

    it('should reschedule a Procedure into the current time slot but not an ended one', async () => {
      const fixtures = await createFixtures();
      const plan = await createExistingPlan(fixtures);
      const created = await appointmentRepository.createAppointment(procedureData(fixtures, plan));
      if (!created.success) throw new Error('appointment creation failed');
      const reschedule = (startTime: string, endTime: string) =>
        appointmentRepository.rescheduleAppointment({
          id: created.data.id,
          tenantId: fixtures.tenantId,
          timeZone: 'Asia/Kolkata',
          bookingPath: 'PROCEDURE',
          rescheduleReason: 'Patient arrived early',
          slotDate: '2099-12-31',
          startTime,
          endTime,
        });

      await expect(reschedule('08:45', '09:30')).resolves.toEqual({
        success: false,
        outcome: 'slot-past',
      });

      setTenantTime('09:15');
      await expect(reschedule('09:00', '09:45')).resolves.toEqual({
        success: false,
        outcome: 'slot-past',
      });

      setTenantTime('09:07');
      await expect(reschedule('09:00', '09:45')).resolves.toMatchObject({
        success: true,
        data: { startTime: '09:00', endTime: '09:45' },
      });
    });
  });

  describe('findPotentialPatientMatches', () => {
    async function insertPatient(tenantId: string, firstName: string, phone: string) {
      const [patient] = await db
        .insert(patientTable)
        .values({
          tenantId,
          mrn: `MRN-PHONE-${firstName}-${sequence}`,
          firstName,
          lastName: 'Rao',
          gender: 'female',
          dateOfBirth: '1990-05-14',
          phone,
          registrationStatus: 'registered',
          isActive: true,
        })
        .returning({ id: patientTable.id });

      return patient;
    }

    it('should find a patient saved as +971501234567 for a booking with 0501234567', async () => {
      const fixtures = await createFixtures();
      const saved = await insertPatient(fixtures.tenantId, 'Meera', '+971501234567');

      // The booking API normalises 0501234567 to +971501234567 before this call;
      // both spellings must find the same chart.
      for (const phone of ['+971501234567', '0501234567']) {
        await expect(
          appointmentRepository.findPotentialPatientMatches(
            fixtures.tenantId,
            'Meera',
            'Rao',
            phone
          )
        ).resolves.toEqual([expect.objectContaining({ id: saved.id })]);
      }
    });

    it('should find patients saved before the +<code><number> format', async () => {
      const fixtures = await createFixtures();
      const legacy = await Promise.all(
        ['0501234567', '971501234567', '00971501234567', '050-123 4567'].map((phone, index) =>
          insertPatient(fixtures.tenantId, `Legacy${index}`, phone)
        )
      );

      for (const [index, patient] of legacy.entries()) {
        await expect(
          appointmentRepository.findPotentialPatientMatches(
            fixtures.tenantId,
            `Legacy${index}`,
            'Rao',
            '+971501234567'
          )
        ).resolves.toEqual([expect.objectContaining({ id: patient.id })]);
      }
    });

    it('should not match a different number or another tenant', async () => {
      const fixtures = await createFixtures();
      const other = await createFixtures();
      await insertPatient(fixtures.tenantId, 'Meera', '+971501234568');
      await insertPatient(other.tenantId, 'Meera', '+971501234567');

      await expect(
        appointmentRepository.findPotentialPatientMatches(
          fixtures.tenantId,
          'Meera',
          'Rao',
          '+971501234567'
        )
      ).resolves.toEqual([]);
    });
  });

  describe('getAppointmentByBookingNumber', () => {
    it('should find an appointment by its booking number case-insensitively', async () => {
      const fixtures = await createFixtures();
      const created = await appointmentRepository.createAppointment(appointmentData(fixtures));
      if (!created.success) throw new Error('appointment creation failed');

      await expect(
        appointmentRepository.getAppointmentByBookingNumber(
          created.data.bookingNumber.toLowerCase(),
          fixtures.tenantId
        )
      ).resolves.toMatchObject({ id: created.data.id, bookingNumber: created.data.bookingNumber });
    });

    it('should trim surrounding whitespace from the booking number', async () => {
      const fixtures = await createFixtures();
      const created = await appointmentRepository.createAppointment(appointmentData(fixtures));
      if (!created.success) throw new Error('appointment creation failed');

      await expect(
        appointmentRepository.getAppointmentByBookingNumber(
          `  ${created.data.bookingNumber}  `,
          fixtures.tenantId
        )
      ).resolves.toMatchObject({ id: created.data.id });
    });

    it('should not find an appointment belonging to another tenant', async () => {
      const fixtures = await createFixtures();
      const other = await createFixtures();
      const created = await appointmentRepository.createAppointment(appointmentData(fixtures));
      if (!created.success) throw new Error('appointment creation failed');

      await expect(
        appointmentRepository.getAppointmentByBookingNumber(
          created.data.bookingNumber,
          other.tenantId
        )
      ).resolves.toBeUndefined();
    });

    it('should return undefined for an unknown booking number', async () => {
      const fixtures = await createFixtures();

      await expect(
        appointmentRepository.getAppointmentByBookingNumber('APT-9999', fixtures.tenantId)
      ).resolves.toBeUndefined();
    });
  });

  describe('getAppointments', () => {
    it('should list Appointments for one tenant ordered by earliest slot time on a date', async () => {
      const fixtures = await createFixtures();
      const later = await appointmentRepository.createAppointment(
        appointmentData(fixtures, { slotTimes: ['09:30'], remarks: 'Later slot' })
      );
      const earlier = await appointmentRepository.createAppointment(
        appointmentData(fixtures, { slotTimes: ['09:00'], remarks: 'Earlier slot' })
      );
      if (!later.success || !earlier.success) throw new Error('appointment creation failed');

      const result = await appointmentRepository.getAppointments({
        tenantId: fixtures.tenantId,
        slotDate: '2099-12-31',
      });

      expect(result).toMatchObject({
        total: 2,
        data: [
          { id: earlier.data.id, slotDate: '31-12-2099', slots: [{ slotTime: '09:00' }] },
          { id: later.data.id, slotDate: '31-12-2099', slots: [{ slotTime: '09:30' }] },
        ],
      });
    });

    it('should list Appointments from an inclusive date in ascending schedule order', async () => {
      const fixtures = await createFixtures();
      await db
        .update(doctorScheduleTable)
        .set({ slotToDate: '2100-01-02' })
        .where(
          and(
            eq(doctorScheduleTable.tenantId, fixtures.tenantId),
            eq(doctorScheduleTable.doctorId, fixtures.doctorId)
          )
        );
      const first = await appointmentRepository.createAppointment(
        appointmentData(fixtures, { slotDate: '2099-12-31', slotTimes: ['09:30'] })
      );
      const excluded = await appointmentRepository.createAppointment(
        appointmentData(fixtures, { slotDate: '2100-01-01', slotTimes: ['09:15'] })
      );
      const second = await appointmentRepository.createAppointment(
        appointmentData(fixtures, { slotDate: '2100-01-02', slotTimes: ['09:00'] })
      );
      if (!first.success || !excluded.success || !second.success) {
        throw new Error('appointment creation failed');
      }
      await db
        .update(appointmentTable)
        .set({ appointmentStatusId: fixtures.cancelledStatus.id })
        .where(eq(appointmentTable.id, excluded.data.id));

      const result = await appointmentRepository.getAppointments({
        tenantId: fixtures.tenantId,
        fromDate: '2099-12-31',
        statusCategories: ['SCHEDULED', 'CONFIRMED', 'CHECKED_IN'],
      });

      expect(result).toMatchObject({
        total: 2,
        data: [
          { id: first.data.id, slotDate: '31-12-2099' },
          { id: second.data.id, slotDate: '02-01-2100' },
        ],
      });
    });

    it('should filter Appointments by doctor, patient, Therapist, status, and search text', async () => {
      const fixtures = await createFixtures();
      const created = await appointmentRepository.createAppointment(appointmentData(fixtures));
      if (!created.success) throw new Error('appointment creation failed');
      const plan = await createExistingPlan(fixtures);
      const procedure = await appointmentRepository.createAppointment(
        procedureData(fixtures, plan)
      );
      if (!procedure.success) throw new Error('procedure creation failed');

      const byDoctor = await appointmentRepository.getAppointments({
        tenantId: fixtures.tenantId,
        doctorId: fixtures.doctorId,
      });
      const byPatient = await appointmentRepository.getAppointments({
        tenantId: fixtures.tenantId,
        patientId: fixtures.patient.id,
      });
      const byTherapist = await appointmentRepository.getAppointments({
        tenantId: fixtures.tenantId,
        therapistId: fixtures.therapistId,
      });
      const byStatus = await appointmentRepository.getAppointments({
        tenantId: fixtures.tenantId,
        appointmentStatusId: created.data.appointmentStatus.id,
      });
      const byBookingNumber = await appointmentRepository.getAppointments({
        tenantId: fixtures.tenantId,
        query: created.data.bookingNumber.toLowerCase(),
      });
      const byPatientName = await appointmentRepository.getAppointments({
        tenantId: fixtures.tenantId,
        query: 'asha',
      });
      const noMatch = await appointmentRepository.getAppointments({
        tenantId: fixtures.tenantId,
        query: 'nobody',
      });

      expect(byDoctor.total).toBe(1);
      expect(byPatient.total).toBe(2);
      expect(byTherapist).toMatchObject({
        total: 1,
        data: [{ id: procedure.data.id, therapist: { id: fixtures.therapistId } }],
      });
      expect(byStatus.total).toBe(2);
      expect(byBookingNumber.total).toBe(1);
      expect(byPatientName.total).toBe(2);
      expect(noMatch).toMatchObject({ total: 0, data: [] });
    });

    it('should not list Appointments belonging to another tenant', async () => {
      const fixtures = await createFixtures();
      const other = await createFixtures();
      await appointmentRepository.createAppointment(appointmentData(fixtures));

      await expect(
        appointmentRepository.getAppointments({ tenantId: other.tenantId })
      ).resolves.toMatchObject({ total: 0, data: [] });
    });

    it('should paginate Appointments', async () => {
      const fixtures = await createFixtures();
      await appointmentRepository.createAppointment(
        appointmentData(fixtures, { slotTimes: ['09:00'] })
      );
      await appointmentRepository.createAppointment(
        appointmentData(fixtures, { slotTimes: ['09:15'] })
      );

      const page = await appointmentRepository.getAppointments({
        tenantId: fixtures.tenantId,
        slotDate: '2099-12-31',
        page: 2,
        limit: 1,
      });

      expect(page.total).toBe(2);
      expect(page.data).toHaveLength(1);
      expect(page.data[0]?.slots[0]?.slotTime).toBe('09:15');
    });
  });

  it('should only book rotas worked on the day of the cycle', async () => {
    const fixtures = await createFixtures();
    const { tenantId, doctorId, rotaId } = fixtures;
    // 31 December 2099 is a Thursday: cycle day 3.
    const setCycle = (cycleDay: number | null, cycleWeeks = 1) =>
      Promise.all([
        db.update(doctorScheduleRotaTable).set({ cycleDay }),
        db.update(doctorScheduleTable).set({ cycleWeeks }),
      ]);
    const context = () =>
      appointmentRepository.getSlotBookingContext(tenantId, doctorId, rotaId, '2099-12-31');

    await setCycle(3);
    await expect(context()).resolves.toMatchObject({ rotaName: 'Morning Rota' });
    await setCycle(4);
    await expect(context()).resolves.toBeUndefined();
    const twoWeekDay = cycleDayOf('2099-12-31', 2);
    await setCycle(twoWeekDay, 2);
    await expect(context()).resolves.toMatchObject({ rotaName: 'Morning Rota' });
    await setCycle((twoWeekDay + 7) % 14, 2);
    await expect(context()).resolves.toBeUndefined();
  });

  it('should let a Custom Schedule decide what can be booked', async () => {
    const fixtures = await createFixtures();
    const { tenantId, doctorId, rotaId } = fixtures;
    const [evening] = await db
      .insert(doctorRotaTable)
      .values({ tenantId, name: 'Evening Rota', fromTime: '17:00', toTime: '18:00' })
      .returning({ id: doctorRotaTable.id });
    const period = { tenantId, doctorId, fromDate: '2099-12-31', toDate: '2099-12-31' };
    const context = (id: number, lock = false) =>
      db.transaction((tx) =>
        appointmentRepository.getSlotBookingContext(tenantId, doctorId, id, '2099-12-31', tx, lock)
      );

    await doctorCustomScheduleRepository.createDoctorCustomSchedule({
      ...period,
      type: 'HOURS',
      rotaIds: [evening.id],
    });
    await expect(context(rotaId)).resolves.toBeUndefined();
    await expect(context(evening.id, true)).resolves.toMatchObject({
      rotaName: 'Evening Rota',
      durationMinutes: 15,
    });
    await expect(
      appointmentRepository.createAppointment(
        appointmentData(fixtures, { doctorRotaId: evening.id, slotTimes: ['17:00', '17:15'] })
      )
    ).resolves.toMatchObject({ success: true });

    await doctorCustomScheduleRepository.createDoctorCustomSchedule({
      ...period,
      type: 'LEAVE',
      rotaIds: [],
    });
    await expect(context(evening.id)).resolves.toBeUndefined();
    await expect(context(rotaId)).resolves.toBeUndefined();
  });

  it('should list the open Consultations of a Tenant, Doctor and period', async () => {
    const fixtures = await createFixtures();
    const other = await createFixtures();
    const booked = await appointmentRepository.createAppointment(appointmentData(fixtures));
    const cancelled = await appointmentRepository.createAppointment(
      appointmentData(fixtures, { slotTimes: ['09:30'] })
    );
    if (!booked.success || !cancelled.success) {
      throw new Error('Expected the Appointments to be created');
    }
    await db
      .update(appointmentTable)
      .set({ appointmentStatusId: fixtures.cancelledStatus.id })
      .where(eq(appointmentTable.id, cancelled.data.id));
    const { tenantId, doctorId } = fixtures;

    await expect(
      appointmentRepository.getOpenConsultations({ tenantId, fromDate: '2099-12-31' })
    ).resolves.toEqual([
      {
        id: booked.data.id,
        doctorId,
        slotDate: '2099-12-31',
        startTime: '09:00',
        endTime: '09:30',
        patientName: 'Asha Rao',
        bookingNumber: booked.data.bookingNumber,
      },
    ]);
    for (const none of [
      { tenantId: other.tenantId, fromDate: '2099-12-31' },
      { tenantId, fromDate: '2099-12-31', doctorId: doctorId + 1000 },
      { tenantId, fromDate: '2099-12-01', toDate: '2099-12-30' },
    ]) {
      await expect(appointmentRepository.getOpenConsultations(none)).resolves.toEqual([]);
    }
  });
});

describe('Appointment repository setAppointmentTreatment', () => {
  type Fixtures = Awaited<ReturnType<typeof createFixtures>>;

  function treatmentChange(fixtures: Fixtures, id: number, treatmentId: number) {
    return { id, treatmentId, tenantId: fixtures.tenantId, doctorId: fixtures.doctorId };
  }

  async function book(data: ValidatedCreateAppointmentData) {
    const result = await appointmentRepository.createAppointment(data);
    if (!result.success) throw new Error('Expected the Appointment to be created');
    return result.data;
  }

  async function bookedPlan(appointmentId: number) {
    const [row] = await db
      .select({
        planId: appointmentTable.patientTreatmentPlanId,
        sessionId: appointmentTable.patientTreatmentPlanSessionId,
      })
      .from(appointmentTable)
      .where(eq(appointmentTable.id, appointmentId));
    return row;
  }

  async function planOverride(planId: number) {
    const [row] = await db
      .select({ statusOverride: patientTreatmentPlanTable.statusOverride })
      .from(patientTreatmentPlanTable)
      .where(eq(patientTreatmentPlanTable.id, planId));
    return row.statusOverride;
  }

  async function activeReservations(tenantId: string) {
    return db
      .select({
        appointmentId: patientTreatmentPlanSessionReservationTable.appointmentId,
        sessionId: patientTreatmentPlanSessionReservationTable.patientTreatmentPlanSessionId,
      })
      .from(patientTreatmentPlanSessionReservationTable)
      .where(
        and(
          eq(patientTreatmentPlanSessionReservationTable.tenantId, tenantId),
          eq(patientTreatmentPlanSessionReservationTable.isDeleted, false)
        )
      );
  }

  it('should record a Treatment on a Consultation without starting a Plan', async () => {
    const fixtures = await createFixtures();
    const booked = await book(appointmentData(fixtures));

    const result = await appointmentRepository.setAppointmentTreatment({
      ...treatmentChange(fixtures, booked.id, fixtures.treatmentId),
      bookingPath: 'CONSULTATION',
    });

    expect(result).toMatchObject({
      success: true,
      data: { id: booked.id, treatment: { id: fixtures.treatmentId }, treatmentSession: null },
    });
    expect(await bookedPlan(booked.id)).toEqual({ planId: null, sessionId: null });
    expect(await activeReservations(fixtures.tenantId)).toEqual([]);
  });

  it('should keep the Notes for Therapist until they are changed', async () => {
    const fixtures = await createFixtures();
    const other = await createFixtures();
    const plan = await createExistingPlan(fixtures);
    const booked = await book(procedureData(fixtures, plan, { doctorId: fixtures.doctorId }));
    const bookedBefore = await bookedPlan(booked.id);
    const replacement = await createRepeatableTreatment(fixtures, `NOTES${sequence}`);
    const { treatmentId, ...change } = {
      ...treatmentChange(fixtures, booked.id, replacement.treatmentId),
      bookingPath: 'PROCEDURE' as const,
    };
    expect(booked.notesForTherapist).toBeNull();

    // Notes alone leave the Treatment, its Plan and the booked Session as they are.
    const notes = { ...change, notesForTherapist: 'Warm oil only' };
    expect(
      await appointmentRepository.setAppointmentTreatment({ ...notes, tenantId: other.tenantId })
    ).toEqual({ success: false, outcome: 'not-found' });
    expect(await appointmentRepository.setAppointmentTreatment(notes)).toMatchObject({
      success: true,
      data: { notesForTherapist: 'Warm oil only', treatment: { id: booked.treatment?.id } },
    });
    expect(await bookedPlan(booked.id)).toEqual(bookedBefore);

    expect(
      await appointmentRepository.setAppointmentTreatment({
        ...change,
        treatmentId,
        totalSessions: 3,
      })
    ).toMatchObject({
      success: true,
      data: { notesForTherapist: 'Warm oil only', treatment: { id: treatmentId } },
    });
    expect(
      await appointmentRepository.setAppointmentTreatment({ ...change, notesForTherapist: null })
    ).toMatchObject({ success: true, data: { notesForTherapist: null } });
  });

  it('should let a change without a Doctor, a Tenant Admin, through', async () => {
    const fixtures = await createFixtures();
    const booked = await book(appointmentData(fixtures));

    expect(
      await appointmentRepository.setAppointmentTreatment({
        ...treatmentChange(fixtures, booked.id, fixtures.treatmentId),
        doctorId: undefined,
        bookingPath: 'CONSULTATION',
      })
    ).toMatchObject({ success: true, data: { treatment: { id: fixtures.treatmentId } } });
  });

  it('should move a Procedure to a new Plan and stop the unused one it replaces', async () => {
    const fixtures = await createFixtures();
    const oldPlan = await createExistingPlan(fixtures);
    const booked = await book(procedureData(fixtures, oldPlan, { doctorId: fixtures.doctorId }));
    const replacement = await createRepeatableTreatment(fixtures, `NEW${sequence}`);

    const result = await appointmentRepository.setAppointmentTreatment({
      ...treatmentChange(fixtures, booked.id, replacement.treatmentId),
      totalSessions: 3,
      bookingPath: 'PROCEDURE',
    });

    expect(result).toMatchObject({
      success: true,
      data: {
        startTime: '10:00',
        endTime: '11:00',
        therapist: { id: fixtures.therapistId },
        treatment: { id: replacement.treatmentId },
        treatmentSession: { id: replacement.templateId },
      },
    });
    const { planId, sessionId } = await bookedPlan(booked.id);
    expect(planId).not.toBe(oldPlan.planId);
    expect(await activeReservations(fixtures.tenantId)).toEqual([
      { appointmentId: booked.id, sessionId },
    ]);
    expect(await planOverride(oldPlan.planId)).toBe('STOPPED');
    expect(await planOverride(planId!)).toBeNull();
  });

  it('should refuse a Treatment whose Therapist Skill the assigned Therapist lacks', async () => {
    const fixtures = await createFixtures();
    const { tenantId, therapistId } = fixtures;
    const booked = await book(
      procedureData(fixtures, await createExistingPlan(fixtures), { doctorId: fixtures.doctorId })
    );
    const before = await bookedPlan(booked.id);
    const { treatmentId, templateId } = await createRepeatableTreatment(fixtures, `SK${sequence}`);
    const treatmentSkill = await createTherapistSkill(tenantId, 'Massage');
    const templateSkill = await createTherapistSkill(tenantId, 'Shirodhara');
    await db
      .update(treatmentTable)
      .set({ therapistSkillId: treatmentSkill })
      .where(eq(treatmentTable.id, treatmentId));
    await db
      .update(treatmentSessionTable)
      .set({ therapistSkillId: templateSkill })
      .where(eq(treatmentSessionTable.id, templateId));
    // The Session template's Skill wins, so having the Treatment's own is not enough.
    await db
      .insert(therapistSkillAssignmentTable)
      .values({ tenantId, therapistId, therapistSkillId: treatmentSkill });
    const change = {
      ...treatmentChange(fixtures, booked.id, treatmentId),
      totalSessions: 3,
      bookingPath: 'PROCEDURE' as const,
    };

    expect(await appointmentRepository.setAppointmentTreatment(change)).toEqual({
      success: false,
      outcome: 'therapist-unskilled',
    });
    expect(await bookedPlan(booked.id)).toEqual(before);
    expect(
      await db
        .select({ id: patientTreatmentPlanTable.id })
        .from(patientTreatmentPlanTable)
        .where(eq(patientTreatmentPlanTable.tenantId, tenantId))
    ).toHaveLength(1);

    await db
      .insert(therapistSkillAssignmentTable)
      .values({ tenantId, therapistId, therapistSkillId: templateSkill });
    expect(await appointmentRepository.setAppointmentTreatment(change)).toMatchObject({
      success: true,
      data: { treatment: { id: treatmentId } },
    });
  });

  it('should keep the replaced Plan when another of its Sessions is still booked', async () => {
    const fixtures = await createFixtures();
    const { treatmentId } = await createRepeatableTreatment(fixtures, `REP${sequence}`);
    const { patientTreatmentPlanId, patientTreatmentPlanSessionId, ...details } = procedureData(
      fixtures,
      { planId: 0, sessionId: 0 },
      { doctorId: fixtures.doctorId }
    );
    expect([patientTreatmentPlanId, patientTreatmentPlanSessionId]).toEqual([0, 0]);
    const first = await book({ ...details, treatmentId, totalSessions: 2 });
    const { planId } = await bookedPlan(first.id);
    const [, second] = await db
      .select({ id: patientTreatmentPlanSessionTable.id })
      .from(patientTreatmentPlanSessionTable)
      .where(eq(patientTreatmentPlanSessionTable.patientTreatmentPlanId, planId!))
      .orderBy(patientTreatmentPlanSessionTable.sessionNumber);
    const plan = { planId: planId!, sessionId: second.id };
    await book(procedureData(fixtures, plan, { startTime: '12:00', endTime: '13:00' }));

    const result = await appointmentRepository.setAppointmentTreatment({
      ...treatmentChange(fixtures, first.id, fixtures.treatmentId),
      bookingPath: 'PROCEDURE',
    });

    expect(result.success).toBe(true);
    expect(await planOverride(planId!)).toBeNull();
  });

  it('should book the given Session of a current Plan instead of starting a new one', async () => {
    const fixtures = await createFixtures();
    const { treatmentId } = await createRepeatableTreatment(fixtures, `REP${sequence}`);
    const { patientTreatmentPlanId, patientTreatmentPlanSessionId, ...details } = procedureData(
      fixtures,
      { planId: 0, sessionId: 0 },
      { doctorId: fixtures.doctorId }
    );
    expect([patientTreatmentPlanId, patientTreatmentPlanSessionId]).toEqual([0, 0]);
    const booked = await book({ ...details, treatmentId, totalSessions: 1 });
    const planSession = await createExistingPlan(fixtures);

    const change = {
      ...treatmentChange(fixtures, booked.id, fixtures.treatmentId),
      planSession,
      bookingPath: 'PROCEDURE' as const,
    };
    expect(await appointmentRepository.setAppointmentTreatment(change)).toMatchObject({
      success: true,
    });
    expect(await bookedPlan(booked.id)).toEqual(planSession);

    // The Session is taken now, so nothing changes when it is asked for again.
    expect(await appointmentRepository.setAppointmentTreatment(change)).toEqual({
      success: false,
      outcome: 'plan-session-unavailable',
    });
    expect(await bookedPlan(booked.id)).toEqual(planSession);
  });

  it("should refuse another Tenant's or Doctor's Appointment, and one no longer open", async () => {
    const fixtures = await createFixtures();
    const other = await createFixtures();
    const booked = await book(appointmentData(fixtures));
    const change = {
      ...treatmentChange(fixtures, booked.id, fixtures.treatmentId),
      bookingPath: 'CONSULTATION' as const,
    };

    expect(
      await appointmentRepository.setAppointmentTreatment({ ...change, tenantId: other.tenantId })
    ).toEqual({ success: false, outcome: 'not-found' });
    expect(
      await appointmentRepository.setAppointmentTreatment({ ...change, doctorId: other.doctorId })
    ).toEqual({ success: false, outcome: 'not-own' });
    expect(
      await appointmentRepository.setAppointmentTreatment({
        ...change,
        treatmentId: other.treatmentId,
      })
    ).toEqual({ success: false, outcome: 'treatment-invalid' });

    await db
      .update(appointmentTable)
      .set({ appointmentStatusId: fixtures.cancelledStatus.id })
      .where(eq(appointmentTable.id, booked.id));
    expect(await appointmentRepository.setAppointmentTreatment(change)).toEqual({
      success: false,
      outcome: 'ineligible',
    });
  });

  it('should tell whose Visit an Appointment became', async () => {
    const fixtures = await createFixtures();
    const other = await createFixtures();
    const booked = await book(appointmentData(fixtures));
    const { tenantId, doctorId } = fixtures;

    expect(await appointmentRepository.hasVisitWithDoctor(booked.id, doctorId, tenantId)).toBe(
      false
    );

    await db.insert(visitTable).values({
      tenantId,
      doctorId,
      appointmentId: booked.id,
      patientId: fixtures.patient.id,
      visitTypeId: fixtures.visitType.id,
      visitNumber: 'VIS-1',
      visitDate: '2099-12-31',
      queueToken: 1,
      status: 'CHECKED_IN',
    });

    expect(await appointmentRepository.hasVisitWithDoctor(booked.id, doctorId, tenantId)).toBe(
      true
    );
    expect(
      await appointmentRepository.hasVisitWithDoctor(booked.id, other.doctorId, tenantId)
    ).toBe(false);
    expect(
      await appointmentRepository.hasVisitWithDoctor(booked.id, doctorId, other.tenantId)
    ).toBe(false);
  });
});

describe('Appointment repository updateAppointment and deleteAppointment', () => {
  type Fixtures = Awaited<ReturnType<typeof createFixtures>>;

  async function book(data: ValidatedCreateAppointmentData) {
    const result = await appointmentRepository.createAppointment(data);
    if (!result.success) throw new Error('Expected the Appointment to be created');
    return result.data;
  }

  function edit(fixtures: Fixtures, id: number) {
    return { id, tenantId: fixtures.tenantId, timeZone: 'Asia/Kolkata' };
  }

  async function addRoom(fixtures: Fixtures, roomNumber: string) {
    const [{ roomTypeId }] = await db
      .select({ roomTypeId: roomTable.roomTypeId })
      .from(roomTable)
      .where(eq(roomTable.id, fixtures.roomId));
    const [room] = await db
      .insert(roomTable)
      .values({ roomTypeId, roomNumber, tenantId: fixtures.tenantId })
      .returning({ id: roomTable.id });
    return room.id;
  }

  it('should edit a Consultation in its own Tenant only, keeping its status and slots', async () => {
    const fixtures = await createFixtures();
    const other = await createFixtures();
    const booked = await book(appointmentData(fixtures, { remarks: 'Old' }));
    const [type] = await db
      .insert(appointmentTypeTable)
      .values({ tenantId: fixtures.tenantId, name: 'Review', code: 'REV' })
      .returning({ id: appointmentTypeTable.id });
    await db
      .update(appointmentTable)
      .set({ appointmentStatusId: fixtures.confirmedStatus.id })
      .where(eq(appointmentTable.id, booked.id));
    const change = { ...edit(fixtures, booked.id), appointmentTypeId: type.id, remarks: null };

    expect(
      await appointmentRepository.updateAppointment({ ...change, tenantId: other.tenantId })
    ).toEqual({ success: false, outcome: 'not-found' });
    expect(await appointmentRepository.updateAppointment(change)).toMatchObject({
      success: true,
      data: {
        remarks: null,
        slots: booked.slots,
        appointmentType: { id: type.id },
        appointmentReason: { id: fixtures.reason.id },
        appointmentStatus: { category: 'confirmed' },
      },
    });

    await db
      .update(appointmentTable)
      .set({ appointmentStatusId: fixtures.cancelledStatus.id })
      .where(eq(appointmentTable.id, booked.id));
    expect(await appointmentRepository.updateAppointment(change)).toEqual({
      success: false,
      outcome: 'ineligible',
    });
  });

  it('should move a Procedure only to a Room that is free and available', async () => {
    const fixtures = await createFixtures();
    const plan = await createExistingPlan(fixtures);
    const booked = await book(procedureData(fixtures, plan, { doctorId: fixtures.doctorId }));
    const freeRoomId = await addRoom(fixtures, 'FREE');
    const busyRoomId = await addRoom(fixtures, 'BUSY');
    await db.insert(appointmentTable).values({
      tenantId: fixtures.tenantId,
      bookingPath: 'PROCEDURE',
      bookingNumber: 'APT-BUSY',
      roomId: busyRoomId,
      patientId: (await createAdditionalPatient(fixtures)).id,
      appointmentStatusId: fixtures.scheduledStatus.id,
      slotDate: '2099-12-31',
      startTime: '10:30',
      endTime: '11:30',
    });
    const change = edit(fixtures, booked.id);

    expect(
      await appointmentRepository.updateAppointment({ ...change, roomId: busyRoomId })
    ).toEqual({ success: false, outcome: 'room-unavailable' });
    expect(
      await appointmentRepository.updateAppointment({
        ...change,
        doctorId: null,
        roomId: freeRoomId,
        therapistId: fixtures.therapistId,
      })
    ).toMatchObject({
      success: true,
      data: { doctor: null, roomId: freeRoomId, therapist: { id: fixtures.therapistId } },
    });

    await db.update(roomTable).set({ isDeleted: true }).where(eq(roomTable.id, fixtures.roomId));
    expect(
      await appointmentRepository.updateAppointment({ ...change, roomId: fixtures.roomId })
    ).toEqual({ success: false, outcome: 'invalid-reference' });
  });

  it('should reassign the Therapist only while free and not in the past', async () => {
    const fixtures = await createFixtures();
    const plan = await createExistingPlan(fixtures);
    const booked = await book(procedureData(fixtures, plan));
    const userId = `${fixtures.tenantId}-second-therapist`;
    await db.insert(user).values({ id: userId, name: 'Devi', email: `${userId}@example.com` });
    await db.insert(staffProfileTable).values({ userId, tenantId: fixtures.tenantId });
    const [therapist] = await db
      .insert(therapistTable)
      .values({ userId, isActive: true, tenantId: fixtures.tenantId })
      .returning({ id: therapistTable.id });
    const [busy] = await db
      .insert(appointmentTable)
      .values({
        tenantId: fixtures.tenantId,
        bookingPath: 'PROCEDURE',
        bookingNumber: 'APT-BUSY',
        therapistId: therapist.id,
        patientId: (await createAdditionalPatient(fixtures)).id,
        appointmentStatusId: fixtures.scheduledStatus.id,
        slotDate: '2099-12-31',
        startTime: '10:30',
        endTime: '11:30',
      })
      .returning({ id: appointmentTable.id });
    const change = { ...edit(fixtures, booked.id), therapistId: therapist.id };

    expect(await appointmentRepository.updateAppointment(change)).toEqual({
      success: false,
      outcome: 'therapist-unavailable',
    });

    expect(await appointmentRepository.deleteAppointment(busy.id, fixtures.tenantId)).toBe(
      'deleted'
    );

    const therapistSkillId = await createTherapistSkill(fixtures.tenantId, 'Shirodhara');
    await db
      .update(treatmentTable)
      .set({ therapistSkillId })
      .where(eq(treatmentTable.id, fixtures.treatmentId));
    expect(await appointmentRepository.updateAppointment(change)).toEqual({
      success: false,
      outcome: 'therapist-unskilled',
    });
    await db
      .insert(therapistSkillAssignmentTable)
      .values({ therapistSkillId, tenantId: fixtures.tenantId, therapistId: therapist.id });

    await db
      .update(appointmentTable)
      .set({ slotDate: '2020-01-01' })
      .where(eq(appointmentTable.id, booked.id));
    expect(await appointmentRepository.updateAppointment(change)).toEqual({
      success: false,
      outcome: 'therapist-past',
    });

    await db
      .update(appointmentTable)
      .set({ slotDate: '2099-12-31' })
      .where(eq(appointmentTable.id, booked.id));
    expect(await appointmentRepository.updateAppointment(change)).toMatchObject({
      success: true,
      data: { therapist: { id: therapist.id } },
    });
  });

  it('should delete a Consultation in its own Tenant only and free its slots', async () => {
    const fixtures = await createFixtures();
    const other = await createFixtures();
    const booked = await book(appointmentData(fixtures));

    expect(await appointmentRepository.deleteAppointment(booked.id, other.tenantId)).toBe(
      'not-found'
    );
    expect(await appointmentRepository.deleteAppointment(booked.id, fixtures.tenantId)).toBe(
      'deleted'
    );
    expect(
      await appointmentRepository.getAppointmentById(booked.id, fixtures.tenantId)
    ).toBeUndefined();
    expect(await appointmentRepository.deleteAppointment(booked.id, fixtures.tenantId)).toBe(
      'not-found'
    );

    const [row] = await db
      .select({ isDeleted: appointmentTable.isDeleted, deletedOn: appointmentTable.deletedOn })
      .from(appointmentTable)
      .where(eq(appointmentTable.id, booked.id));
    expect(row).toEqual({ isDeleted: true, deletedOn: expect.any(Date) });

    // The same slots can be booked again, under a new Booking Number.
    const rebooked = await book(appointmentData(fixtures));
    expect(rebooked.bookingNumber).not.toBe(booked.bookingNumber);
  });

  it('should make the Plan Session of a deleted Procedure bookable again', async () => {
    const fixtures = await createFixtures();
    const plan = await createExistingPlan(fixtures);
    const booked = await book(procedureData(fixtures, plan));

    expect(await appointmentRepository.deleteAppointment(booked.id, fixtures.tenantId)).toBe(
      'deleted'
    );
    expect((await book(procedureData(fixtures, plan))).id).not.toBe(booked.id);
  });

  it('should keep an Appointment that is checked in or has a Visit', async () => {
    const fixtures = await createFixtures();
    const { tenantId, doctorId } = fixtures;
    const booked = await book(appointmentData(fixtures));
    const [checkedIn] = await db
      .select({ id: appointmentStatusTable.id })
      .from(appointmentStatusTable)
      .where(
        and(
          eq(appointmentStatusTable.tenantId, tenantId),
          eq(appointmentStatusTable.category, 'CHECKED_IN')
        )
      );
    const setStatus = (appointmentStatusId: number) =>
      db
        .update(appointmentTable)
        .set({ appointmentStatusId })
        .where(eq(appointmentTable.id, booked.id));

    await setStatus(checkedIn.id);
    expect(await appointmentRepository.deleteAppointment(booked.id, tenantId)).toBe('ineligible');

    await db.insert(visitTable).values({
      tenantId,
      doctorId,
      appointmentId: booked.id,
      patientId: fixtures.patient.id,
      visitTypeId: fixtures.visitType.id,
      visitNumber: 'VIS-1',
      visitDate: '2099-12-31',
      queueToken: 1,
      status: 'CANCELLED',
    });
    await setStatus(fixtures.cancelledStatus.id);
    expect(await appointmentRepository.deleteAppointment(booked.id, tenantId)).toBe('has-visit');
    expect(await appointmentRepository.getAppointmentById(booked.id, tenantId)).toBeDefined();
  });
});
