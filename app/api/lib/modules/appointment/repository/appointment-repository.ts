import { alias } from 'drizzle-orm/pg-core';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
} from 'drizzle-orm';

import { cycleDayOf, DEFAULT_SLOT_DURATION_MINUTES } from '@/lib/doctor-roster';
import { getPhoneMatchKeys } from '@/lib/phone-numbers';
import { db } from '@/app/db';
import {
  appointment as appointmentTable,
  appointmentBookingNumberCounter as appointmentBookingNumberCounterTable,
  appointmentSlotReservation as appointmentSlotReservationTable,
} from '@/app/db/schema/appointment';
import { appointmentCancelledReason as appointmentCancelledReasonTable } from '@/app/db/schema/appointment-cancelled-reason';
import { appointmentMode as appointmentModeTable } from '@/app/db/schema/appointment-mode';
import { appointmentReason as appointmentReasonTable } from '@/app/db/schema/appointment-reason';
import { appointmentStatus as appointmentStatusTable } from '@/app/db/schema/appointment-status';
import { appointmentType as appointmentTypeTable } from '@/app/db/schema/appointment-type';
import { user as userTable } from '@/app/db/schema/auth';
import { doctor as doctorTable } from '@/app/db/schema/doctor';
import { therapist as therapistTable } from '@/app/db/schema/therapist';
import { therapistSkill as therapistSkillTable } from '@/app/db/schema/therapist-skill';
import { therapistSkillAssignment as therapistSkillAssignmentTable } from '@/app/db/schema/therapist-skill-assignment';
import {
  doctorCustomSchedule as doctorCustomScheduleTable,
  doctorCustomScheduleRota as doctorCustomScheduleRotaTable,
} from '@/app/db/schema/doctor-custom-schedule';
import { doctorRota as doctorRotaTable } from '@/app/db/schema/doctor-rota';
import {
  doctorSchedule as doctorScheduleTable,
  doctorScheduleRota as doctorScheduleRotaTable,
} from '@/app/db/schema/doctor-schedule';
import { patient as patientTable } from '@/app/db/schema/patient';
import { room as roomTable } from '@/app/db/schema/room';
import {
  treatment as treatmentTable,
  treatmentSession as treatmentSessionTable,
} from '@/app/db/schema/treatment';
import { visit as visitTable } from '@/app/db/schema/visit';
import { allocatePatientMrn } from '../../patient/repository/patient-mrn';
import type { DoctorScheduleAppointment } from '../../doctor-schedule/schemas/doctor-schedule-schema';
import type { AppointmentStatusCategory } from '../../appointment-status/schemas/appointment-status-schema';
import {
  patientTreatmentPlanRepository,
  type PlanSessionBookingContext,
} from '../../patient-treatment-plan/repository/patient-treatment-plan-repository';
import { formatAppointmentBookingNumber } from './appointment-booking-number';
import type {
  Appointment,
  AppointmentListParams,
  PotentialPatientMatch,
  ProcedureResourceAvailabilityParams,
  ValidatedCreateAppointmentData,
  ValidatedCancelAppointmentData,
  ValidatedRescheduleAppointmentData,
  ValidatedSetAppointmentTreatmentData,
  ValidatedUpdateAppointmentData,
} from '../schemas/appointment-schema';
import { formatAppointmentDate } from '../schemas/appointment-schema';
import {
  isCurrentOrFutureProcedureTime,
  isCurrentOrFutureSlotSelection,
  isValidSlotSelection,
} from '../schemas/appointment-slot';

type SelectExecutor = Pick<typeof db, 'select'>;
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type AppointmentRow = Omit<
  Appointment,
  | 'doctor'
  | 'therapist'
  | 'doctorRotaId'
  | 'slotDate'
  | 'appointmentStatus'
  | 'slots'
  | 'treatment'
  | 'treatmentSession'
> & {
  doctor: {
    id: number | null;
    name: string | null;
  };
  therapist: {
    id: number | null;
    name: string | null;
  };
  slotDate: string;
  appointmentStatus: Omit<Appointment['appointmentStatus'], 'category'> & {
    category: string;
  };
  treatment: {
    id: number | null;
    name: string | null;
    code: string | null;
  } | null;
  treatmentSession: {
    id: number | null;
    label: string | null;
    procedure: string | null;
    sessionNumber: number | null;
    durationMinutes: number | null;
    setupMinutes: number | null;
    cleaningMinutes: number | null;
    roomType: string | null;
    therapistSkill: string | null;
  } | null;
};
type AppointmentReservations = {
  doctorRotaId: number | null;
  slots: Appointment['slots'];
};

const therapistUserTable = alias(userTable, 'appointment_therapist_user');

export type AppointmentSlotBookingContext = {
  rotaName: string;
  doctorName: string;
  toTime: string;
  fromTime: string;
  durationMinutes: number;
};

function addMinutesToTime(value: string, minutesToAdd: number) {
  const [hours, minutes] = value.split(':').map(Number);
  const totalMinutes = hours * 60 + minutes + minutesToAdd;
  return `${String(Math.floor(totalMinutes / 60)).padStart(2, '0')}:${String(totalMinutes % 60).padStart(2, '0')}`;
}

const appointmentColumns = {
  id: appointmentTable.id,
  cancelledAt: appointmentTable.cancelledAt,
  remarks: appointmentTable.remarks,
  rescheduleReason: appointmentTable.rescheduleReason,
  notesForTherapist: appointmentTable.notesForTherapist,
  rotaName: appointmentTable.rotaName,
  roomId: appointmentTable.roomId,
  tenantId: appointmentTable.tenantId,
  slotDate: appointmentTable.slotDate,
  endTime: appointmentTable.endTime,
  startTime: appointmentTable.startTime,
  bookingPath: appointmentTable.bookingPath,
  bookingNumber: appointmentTable.bookingNumber,
  createdOn: appointmentTable.createdOn,
  doctor: {
    id: doctorTable.id,
    name: userTable.name,
  },
  therapist: {
    id: therapistTable.id,
    name: therapistUserTable.name,
  },
  patient: {
    id: patientTable.id,
    mrn: patientTable.mrn,
    phone: patientTable.phone,
    lastName: patientTable.lastName,
    firstName: patientTable.firstName,
    registrationStatus: patientTable.registrationStatus,
  },
  appointmentMode: {
    id: appointmentModeTable.id,
    name: appointmentModeTable.name,
    code: appointmentModeTable.code,
  },
  appointmentType: {
    id: appointmentTypeTable.id,
    name: appointmentTypeTable.name,
    code: appointmentTypeTable.code,
  },
  appointmentReason: {
    id: appointmentReasonTable.id,
    name: appointmentReasonTable.name,
    code: appointmentReasonTable.code,
  },
  appointmentCancelledReason: {
    id: appointmentCancelledReasonTable.id,
    name: appointmentCancelledReasonTable.name,
    code: appointmentCancelledReasonTable.code,
  },
  appointmentStatus: {
    id: appointmentStatusTable.id,
    name: appointmentStatusTable.name,
    code: appointmentStatusTable.code,
    category: appointmentStatusTable.category,
  },
  treatment: {
    id: treatmentTable.id,
    name: treatmentTable.name,
    code: treatmentTable.code,
  },
  treatmentSession: {
    id: treatmentSessionTable.id,
    label: treatmentSessionTable.label,
    procedure: treatmentSessionTable.procedure,
    sessionNumber: treatmentSessionTable.sessionNumber,
    durationMinutes: treatmentSessionTable.durationMinutes,
    setupMinutes: treatmentSessionTable.setupMinutes,
    cleaningMinutes: treatmentSessionTable.cleaningMinutes,
    roomType: treatmentSessionTable.roomType,
    therapistSkill: treatmentSessionTable.therapistSkill,
  },
};

function appointmentJoins(executor: SelectExecutor = db) {
  return executor
    .select(appointmentColumns)
    .from(appointmentTable)
    .innerJoin(
      patientTable,
      and(
        eq(patientTable.id, appointmentTable.patientId),
        eq(patientTable.tenantId, appointmentTable.tenantId),
        eq(patientTable.isDeleted, false)
      )
    )
    .leftJoin(
      doctorTable,
      and(
        eq(doctorTable.id, appointmentTable.doctorId),
        eq(doctorTable.tenantId, appointmentTable.tenantId),
        eq(doctorTable.isDeleted, false)
      )
    )
    .leftJoin(userTable, eq(userTable.id, doctorTable.userId))
    .leftJoin(
      therapistTable,
      and(
        eq(therapistTable.id, appointmentTable.therapistId),
        eq(therapistTable.tenantId, appointmentTable.tenantId),
        eq(therapistTable.isDeleted, false)
      )
    )
    .leftJoin(therapistUserTable, eq(therapistUserTable.id, therapistTable.userId))
    .leftJoin(
      appointmentModeTable,
      and(
        eq(appointmentModeTable.id, appointmentTable.appointmentModeId),
        eq(appointmentModeTable.tenantId, appointmentTable.tenantId)
      )
    )
    .leftJoin(
      appointmentTypeTable,
      and(
        eq(appointmentTypeTable.id, appointmentTable.appointmentTypeId),
        eq(appointmentTypeTable.tenantId, appointmentTable.tenantId)
      )
    )
    .leftJoin(
      appointmentReasonTable,
      and(
        eq(appointmentReasonTable.id, appointmentTable.appointmentReasonId),
        eq(appointmentReasonTable.tenantId, appointmentTable.tenantId)
      )
    )
    .leftJoin(
      appointmentCancelledReasonTable,
      and(
        eq(appointmentCancelledReasonTable.id, appointmentTable.appointmentCancelledReasonId),
        eq(appointmentCancelledReasonTable.tenantId, appointmentTable.tenantId)
      )
    )
    .innerJoin(
      appointmentStatusTable,
      and(
        eq(appointmentStatusTable.id, appointmentTable.appointmentStatusId),
        eq(appointmentStatusTable.tenantId, appointmentTable.tenantId),
        eq(appointmentStatusTable.isDeleted, false)
      )
    )
    .leftJoin(
      treatmentTable,
      and(
        eq(treatmentTable.id, appointmentTable.treatmentId),
        eq(treatmentTable.tenantId, appointmentTable.tenantId)
      )
    )
    .leftJoin(
      treatmentSessionTable,
      and(
        eq(treatmentSessionTable.id, appointmentTable.treatmentSessionId),
        eq(treatmentSessionTable.tenantId, appointmentTable.tenantId)
      )
    );
}

function toAppointment(row: AppointmentRow, reservations?: AppointmentReservations): Appointment {
  return {
    ...row,
    slots: reservations?.slots ?? [],
    doctor:
      row.doctor.id === null || row.doctor.name === null
        ? null
        : { id: row.doctor.id, name: row.doctor.name },
    therapist:
      row.therapist.id === null || row.therapist.name === null
        ? null
        : { id: row.therapist.id, name: row.therapist.name },
    treatment:
      row.treatment?.id != null && row.treatment.name != null && row.treatment.code != null
        ? { id: row.treatment.id, name: row.treatment.name, code: row.treatment.code }
        : null,
    treatmentSession:
      row.treatmentSession?.id != null &&
      row.treatmentSession.label != null &&
      row.treatmentSession.procedure != null &&
      row.treatmentSession.sessionNumber != null
        ? {
            id: row.treatmentSession.id,
            label: row.treatmentSession.label,
            procedure: row.treatmentSession.procedure,
            sessionNumber: row.treatmentSession.sessionNumber,
            durationMinutes: row.treatmentSession.durationMinutes,
            setupMinutes: row.treatmentSession.setupMinutes,
            cleaningMinutes: row.treatmentSession.cleaningMinutes,
            roomType: row.treatmentSession.roomType,
            therapistSkill: row.treatmentSession.therapistSkill,
          }
        : null,
    doctorRotaId: reservations?.doctorRotaId ?? null,
    slotDate: formatAppointmentDate(row.slotDate),
    appointmentStatus: {
      ...row.appointmentStatus,
      category:
        row.appointmentStatus.category.toLowerCase() as Appointment['appointmentStatus']['category'],
    },
  };
}

async function getAppointmentSlots(
  appointmentIds: number[],
  tenantId: string,
  executor: SelectExecutor = db
) {
  if (appointmentIds.length === 0) {
    return new Map<number, AppointmentReservations>();
  }

  const rows = await executor
    .select({
      appointmentId: appointmentSlotReservationTable.appointmentId,
      doctorRotaId: appointmentSlotReservationTable.doctorRotaId,
      slotTime: appointmentSlotReservationTable.slotTime,
    })
    .from(appointmentSlotReservationTable)
    .where(
      and(
        eq(appointmentSlotReservationTable.tenantId, tenantId),
        eq(appointmentSlotReservationTable.isDeleted, false),
        inArray(appointmentSlotReservationTable.appointmentId, appointmentIds)
      )
    )
    .orderBy(
      appointmentSlotReservationTable.appointmentId,
      appointmentSlotReservationTable.slotTime
    );

  const slotsByAppointment = new Map<number, AppointmentReservations>();

  for (const row of rows) {
    const reservations = slotsByAppointment.get(row.appointmentId) ?? {
      doctorRotaId: row.doctorRotaId,
      slots: [],
    };
    reservations.slots.push({ slotTime: row.slotTime, status: 'Booked' });
    slotsByAppointment.set(row.appointmentId, reservations);
  }

  return slotsByAppointment;
}

async function getAppointmentById(
  id: number,
  tenantId: string,
  executor: SelectExecutor = db
): Promise<Appointment | undefined> {
  const [row] = await appointmentJoins(executor)
    .where(
      and(
        eq(appointmentTable.id, id),
        eq(appointmentTable.tenantId, tenantId),
        eq(appointmentTable.isDeleted, false)
      )
    )
    .limit(1);

  if (!row) {
    return undefined;
  }

  const slotsByAppointment = await getAppointmentSlots([id], tenantId, executor);

  return toAppointment(row as AppointmentRow, slotsByAppointment.get(id));
}

/** Whether a Visit of this Appointment belongs to the Doctor. */
async function hasVisitWithDoctor(
  appointmentId: number,
  doctorId: number,
  tenantId: string
): Promise<boolean> {
  const [row] = await db
    .select({ id: visitTable.id })
    .from(visitTable)
    .where(
      and(
        eq(visitTable.appointmentId, appointmentId),
        eq(visitTable.doctorId, doctorId),
        eq(visitTable.tenantId, tenantId),
        eq(visitTable.isDeleted, false)
      )
    )
    .limit(1);

  return row !== undefined;
}

async function getAppointments({
  page = 1,
  limit = 10,
  query,
  tenantId,
  doctorId,
  therapistId,
  patientId,
  slotDate,
  fromDate,
  appointmentStatusId,
  statusCategories,
}: AppointmentListParams) {
  const offset = (page - 1) * limit;
  const trimmedQuery = query?.trim();
  const searchCondition = trimmedQuery
    ? or(
        ilike(appointmentTable.bookingNumber, `%${trimmedQuery}%`),
        ilike(patientTable.mrn, `%${trimmedQuery}%`),
        ilike(patientTable.firstName, `%${trimmedQuery}%`),
        ilike(patientTable.lastName, `%${trimmedQuery}%`),
        ilike(userTable.name, `%${trimmedQuery}%`)
      )
    : undefined;
  const whereClause = and(
    eq(appointmentTable.tenantId, tenantId),
    eq(appointmentTable.isDeleted, false),
    slotDate ? eq(appointmentTable.slotDate, slotDate) : undefined,
    fromDate ? gte(appointmentTable.slotDate, fromDate) : undefined,
    doctorId ? eq(appointmentTable.doctorId, doctorId) : undefined,
    therapistId ? eq(appointmentTable.therapistId, therapistId) : undefined,
    patientId ? eq(appointmentTable.patientId, patientId) : undefined,
    appointmentStatusId ? eq(appointmentTable.appointmentStatusId, appointmentStatusId) : undefined,
    statusCategories?.length
      ? inArray(appointmentStatusTable.category, statusCategories)
      : undefined,
    searchCondition
  );
  const earliestSlotTime = sql<string>`coalesce(${appointmentTable.startTime}, (
    select min(${appointmentSlotReservationTable.slotTime})
    from ${appointmentSlotReservationTable}
    where ${appointmentSlotReservationTable.appointmentId} = ${appointmentTable.id}
      and ${appointmentSlotReservationTable.tenantId} = ${appointmentTable.tenantId}
      and ${appointmentSlotReservationTable.isDeleted} = false
  ))`;
  const ordering =
    slotDate || fromDate
      ? [asc(appointmentTable.slotDate), asc(earliestSlotTime), asc(appointmentTable.id)]
      : [desc(appointmentTable.slotDate), asc(earliestSlotTime), desc(appointmentTable.id)];

  const [rows, [{ total }]] = await Promise.all([
    appointmentJoins()
      .where(whereClause)
      .orderBy(...ordering)
      .limit(limit)
      .offset(offset),
    db
      .select({ total: count() })
      .from(appointmentTable)
      .innerJoin(
        patientTable,
        and(
          eq(patientTable.id, appointmentTable.patientId),
          eq(patientTable.tenantId, appointmentTable.tenantId),
          eq(patientTable.isDeleted, false)
        )
      )
      .innerJoin(
        appointmentStatusTable,
        and(
          eq(appointmentStatusTable.id, appointmentTable.appointmentStatusId),
          eq(appointmentStatusTable.tenantId, appointmentTable.tenantId),
          eq(appointmentStatusTable.isDeleted, false)
        )
      )
      .leftJoin(
        doctorTable,
        and(
          eq(doctorTable.id, appointmentTable.doctorId),
          eq(doctorTable.tenantId, appointmentTable.tenantId),
          eq(doctorTable.isDeleted, false)
        )
      )
      .leftJoin(userTable, eq(userTable.id, doctorTable.userId))
      .where(whereClause),
  ]);
  const appointmentIds = rows.map((row) => row.id);
  const slotsByAppointment = await getAppointmentSlots(appointmentIds, tenantId);

  return {
    total,
    data: rows.map((row) => toAppointment(row as AppointmentRow, slotsByAppointment.get(row.id))),
  };
}

async function getAppointmentByBookingNumber(
  bookingNumber: string,
  tenantId: string,
  executor: SelectExecutor = db
): Promise<Appointment | undefined> {
  const [row] = await appointmentJoins(executor)
    .where(
      and(
        sql`lower(${appointmentTable.bookingNumber}) = ${bookingNumber.trim().toLowerCase()}`,
        eq(appointmentTable.tenantId, tenantId),
        eq(appointmentTable.isDeleted, false)
      )
    )
    .limit(1);

  if (!row) {
    return undefined;
  }

  return getAppointmentById(row.id, tenantId, executor);
}

async function getCustomSlotBookingContext(
  {
    tenantId,
    doctorId,
    slotDate,
    doctorRotaId,
    customScheduleId,
  }: {
    tenantId: string;
    doctorId: number;
    slotDate: string;
    doctorRotaId: number;
    customScheduleId: number;
  },
  executor: SelectExecutor,
  lock: boolean
): Promise<AppointmentSlotBookingContext | undefined> {
  // Custom hours keep the slot duration the Doctor regularly works that day.
  const [regular] = await executor
    .select({ durationMinutes: doctorScheduleTable.slotDurationMinutes })
    .from(doctorScheduleTable)
    .where(
      and(
        eq(doctorScheduleTable.tenantId, tenantId),
        eq(doctorScheduleTable.doctorId, doctorId),
        eq(doctorScheduleTable.isDeleted, false),
        lte(doctorScheduleTable.slotFromDate, slotDate),
        gte(doctorScheduleTable.slotToDate, slotDate)
      )
    )
    .limit(1);
  const query = executor
    .select({
      rotaName: doctorRotaTable.name,
      doctorName: userTable.name,
      toTime: doctorRotaTable.toTime,
      fromTime: doctorRotaTable.fromTime,
    })
    .from(doctorCustomScheduleRotaTable)
    .innerJoin(
      doctorRotaTable,
      and(
        eq(doctorRotaTable.id, doctorCustomScheduleRotaTable.doctorRotaId),
        eq(doctorRotaTable.tenantId, tenantId),
        eq(doctorRotaTable.isActive, true),
        eq(doctorRotaTable.isDeleted, false)
      )
    )
    .innerJoin(
      doctorTable,
      and(
        eq(doctorTable.id, doctorId),
        eq(doctorTable.tenantId, tenantId),
        eq(doctorTable.isActive, true),
        eq(doctorTable.isDeleted, false)
      )
    )
    .innerJoin(userTable, eq(userTable.id, doctorTable.userId))
    .where(
      and(
        eq(doctorCustomScheduleRotaTable.tenantId, tenantId),
        eq(doctorCustomScheduleRotaTable.doctorRotaId, doctorRotaId),
        eq(doctorCustomScheduleRotaTable.doctorCustomScheduleId, customScheduleId),
        eq(doctorCustomScheduleRotaTable.isDeleted, false)
      )
    )
    .limit(1);
  const [context] = lock && 'for' in query ? await query.for('update') : await query;

  return context
    ? { ...context, durationMinutes: regular?.durationMinutes ?? DEFAULT_SLOT_DURATION_MINUTES }
    : undefined;
}

async function getSlotBookingContext(
  tenantId: string,
  doctorId: number,
  doctorRotaId: number,
  slotDate: string,
  executor: SelectExecutor = db,
  lock = false
): Promise<AppointmentSlotBookingContext | undefined> {
  const [customSchedule] = await executor
    .select({ id: doctorCustomScheduleTable.id, type: doctorCustomScheduleTable.type })
    .from(doctorCustomScheduleTable)
    .where(
      and(
        eq(doctorCustomScheduleTable.tenantId, tenantId),
        eq(doctorCustomScheduleTable.doctorId, doctorId),
        eq(doctorCustomScheduleTable.isDeleted, false),
        lte(doctorCustomScheduleTable.fromDate, slotDate),
        gte(doctorCustomScheduleTable.toDate, slotDate)
      )
    )
    .limit(1);

  // A Custom Schedule replaces the Regular Schedule for its dates.
  if (customSchedule) {
    return customSchedule.type === 'HOURS'
      ? getCustomSlotBookingContext(
          { tenantId, doctorId, doctorRotaId, slotDate, customScheduleId: customSchedule.id },
          executor,
          lock
        )
      : undefined;
  }

  const query = executor
    .select({
      rotaName: doctorRotaTable.name,
      doctorName: userTable.name,
      toTime: doctorRotaTable.toTime,
      fromTime: doctorRotaTable.fromTime,
      durationMinutes: doctorScheduleTable.slotDurationMinutes,
    })
    .from(doctorScheduleTable)
    .innerJoin(
      doctorScheduleRotaTable,
      and(
        eq(doctorScheduleRotaTable.doctorScheduleId, doctorScheduleTable.id),
        eq(doctorScheduleRotaTable.tenantId, tenantId),
        eq(doctorScheduleRotaTable.isDeleted, false),
        or(
          isNull(doctorScheduleRotaTable.cycleDay),
          ...[1, 2].map((cycleWeeks) =>
            and(
              eq(doctorScheduleTable.cycleWeeks, cycleWeeks),
              eq(doctorScheduleRotaTable.cycleDay, cycleDayOf(slotDate, cycleWeeks))
            )
          )
        )
      )
    )
    .innerJoin(
      doctorRotaTable,
      and(
        eq(doctorRotaTable.id, doctorScheduleRotaTable.doctorRotaId),
        eq(doctorRotaTable.tenantId, tenantId),
        eq(doctorRotaTable.isActive, true),
        eq(doctorRotaTable.isDeleted, false)
      )
    )
    .innerJoin(
      doctorTable,
      and(
        eq(doctorTable.id, doctorScheduleTable.doctorId),
        eq(doctorTable.tenantId, tenantId),
        eq(doctorTable.isActive, true),
        eq(doctorTable.isDeleted, false)
      )
    )
    .innerJoin(userTable, eq(userTable.id, doctorTable.userId))
    .where(
      and(
        eq(doctorScheduleTable.tenantId, tenantId),
        eq(doctorScheduleTable.doctorId, doctorId),
        eq(doctorScheduleRotaTable.doctorRotaId, doctorRotaId),
        eq(doctorScheduleTable.isActive, true),
        eq(doctorScheduleTable.isDeleted, false),
        lte(doctorScheduleTable.slotFromDate, slotDate),
        gte(doctorScheduleTable.slotToDate, slotDate)
      )
    )
    .limit(1);

  const rows = lock && 'for' in query ? await query.for('update') : await query;
  return rows[0];
}

// Matches on name + phone together, OR on Emirates ID alone. An Emirates ID is
// a singleton by law, so a hit on it identifies the patient regardless of the
// name given — which closes the gap where "Mohammed Ali" booking from his
// wife's phone sails past a name+phone check into a second chart.
async function findPotentialPatientMatches(
  tenantId: string,
  firstName: string,
  lastName: string,
  phone: string,
  emiratesId?: string,
  executor: SelectExecutor = db
): Promise<PotentialPatientMatch[]> {
  return executor
    .select({
      id: patientTable.id,
      mrn: patientTable.mrn,
      phone: patientTable.phone,
      isActive: patientTable.isActive,
      lastName: patientTable.lastName,
      firstName: patientTable.firstName,
      registrationStatus: patientTable.registrationStatus,
    })
    .from(patientTable)
    .where(
      and(
        eq(patientTable.tenantId, tenantId),
        eq(patientTable.isDeleted, false),
        or(
          and(
            sql`lower(trim(${patientTable.firstName})) = ${firstName.trim().toLowerCase()}`,
            sql`lower(trim(${patientTable.lastName})) = ${lastName.trim().toLowerCase()}`,
            // Saved phones mix +971501234567, 971501234567 and 0501234567, so
            // compare digits against every form the same number can take.
            inArray(
              sql`regexp_replace(${patientTable.phone}, '[^0-9]', '', 'g')`,
              getPhoneMatchKeys(phone)
            )
          ),
          emiratesId ? eq(patientTable.emiratesId, emiratesId) : undefined
        )
      )
    );
}

async function getReservedSlotTimes(
  tenantId: string,
  doctorId: number,
  slotDate: string,
  slotTimes?: string[],
  {
    executor = db,
    excludeAppointmentId,
  }: { executor?: SelectExecutor; excludeAppointmentId?: number } = {}
) {
  if (slotTimes?.length === 0) {
    return [];
  }

  return executor
    .select({ slotTime: appointmentSlotReservationTable.slotTime })
    .from(appointmentSlotReservationTable)
    .where(
      and(
        eq(appointmentSlotReservationTable.tenantId, tenantId),
        eq(appointmentSlotReservationTable.doctorId, doctorId),
        eq(appointmentSlotReservationTable.slotDate, slotDate),
        eq(appointmentSlotReservationTable.isDeleted, false),
        slotTimes ? inArray(appointmentSlotReservationTable.slotTime, slotTimes) : undefined,
        excludeAppointmentId
          ? ne(appointmentSlotReservationTable.appointmentId, excludeAppointmentId)
          : undefined
      )
    );
}

/**
 * Consultation Appointments still to be seen (Scheduled or Confirmed) between two dates, earliest
 * first. Procedure Appointments are left out: their Doctor is assigned without using a schedule.
 */
async function getOpenConsultations({
  tenantId,
  doctorId,
  toDate,
  fromDate,
}: {
  tenantId: string;
  doctorId?: number;
  toDate?: string;
  fromDate: string;
}): Promise<DoctorScheduleAppointment[]> {
  const rows = await db
    .select({
      id: appointmentTable.id,
      endTime: appointmentTable.endTime,
      doctorId: appointmentTable.doctorId,
      slotDate: appointmentTable.slotDate,
      lastName: patientTable.lastName,
      firstName: patientTable.firstName,
      startTime: appointmentTable.startTime,
      bookingNumber: appointmentTable.bookingNumber,
    })
    .from(appointmentTable)
    .innerJoin(
      appointmentStatusTable,
      and(
        eq(appointmentStatusTable.id, appointmentTable.appointmentStatusId),
        eq(appointmentStatusTable.tenantId, tenantId)
      )
    )
    .innerJoin(
      patientTable,
      and(eq(patientTable.id, appointmentTable.patientId), eq(patientTable.tenantId, tenantId))
    )
    .where(
      and(
        eq(appointmentTable.tenantId, tenantId),
        eq(appointmentTable.isDeleted, false),
        eq(appointmentTable.bookingPath, 'CONSULTATION'),
        inArray(appointmentStatusTable.category, ['SCHEDULED', 'CONFIRMED']),
        gte(appointmentTable.slotDate, fromDate),
        toDate === undefined ? undefined : lte(appointmentTable.slotDate, toDate),
        doctorId === undefined ? undefined : eq(appointmentTable.doctorId, doctorId),
        isNotNull(appointmentTable.startTime),
        isNotNull(appointmentTable.endTime)
      )
    )
    .orderBy(
      asc(appointmentTable.slotDate),
      asc(appointmentTable.startTime),
      asc(appointmentTable.id)
    );

  return rows.flatMap(
    ({ endTime, doctorId: bookedDoctorId, startTime, firstName, lastName, ...row }) =>
      bookedDoctorId === null || startTime === null || endTime === null
        ? []
        : [
            {
              ...row,
              endTime,
              doctorId: bookedDoctorId,
              startTime,
              patientName: `${firstName} ${lastName}`.trim(),
            },
          ]
  );
}

async function getUnavailableProcedureResources(
  { tenantId, slotDate, startTime, endTime, patientId }: ProcedureResourceAvailabilityParams,
  executor: SelectExecutor = db,
  excludeAppointmentId?: number
) {
  const rows = await executor
    .select({
      roomId: appointmentTable.roomId,
      therapistId: appointmentTable.therapistId,
    })
    .from(appointmentTable)
    .innerJoin(
      appointmentStatusTable,
      and(
        eq(appointmentStatusTable.id, appointmentTable.appointmentStatusId),
        eq(appointmentStatusTable.tenantId, appointmentTable.tenantId)
      )
    )
    .where(
      and(
        eq(appointmentTable.tenantId, tenantId),
        eq(appointmentTable.bookingPath, 'PROCEDURE'),
        eq(appointmentTable.slotDate, slotDate),
        eq(appointmentTable.isDeleted, false),
        excludeAppointmentId ? ne(appointmentTable.id, excludeAppointmentId) : undefined,
        inArray(appointmentStatusTable.category, ['SCHEDULED', 'CONFIRMED', 'CHECKED_IN']),
        lt(appointmentTable.startTime, endTime),
        gt(appointmentTable.endTime, startTime)
      )
    );

  const [patientConflict] =
    patientId === undefined
      ? []
      : await executor
          .select({ id: appointmentTable.id })
          .from(appointmentTable)
          .innerJoin(
            appointmentStatusTable,
            and(
              eq(appointmentStatusTable.id, appointmentTable.appointmentStatusId),
              eq(appointmentStatusTable.tenantId, appointmentTable.tenantId)
            )
          )
          .where(
            and(
              eq(appointmentTable.tenantId, tenantId),
              eq(appointmentTable.patientId, patientId),
              eq(appointmentTable.slotDate, slotDate),
              eq(appointmentTable.isDeleted, false),
              excludeAppointmentId ? ne(appointmentTable.id, excludeAppointmentId) : undefined,
              inArray(appointmentStatusTable.category, ['SCHEDULED', 'CONFIRMED', 'CHECKED_IN']),
              lt(appointmentTable.startTime, endTime),
              gt(appointmentTable.endTime, startTime)
            )
          )
          .limit(1);

  return {
    roomIds: [...new Set(rows.flatMap((row) => (row.roomId === null ? [] : [row.roomId])))],
    therapistIds: [
      ...new Set(rows.flatMap((row) => (row.therapistId === null ? [] : [row.therapistId]))),
    ],
    patientUnavailable: patientConflict !== undefined,
  };
}

async function lockProcedureResources(
  tx: Transaction,
  data: {
    tenantId: string;
    slotDate: string;
    roomId: number | null;
    therapistId?: number | null;
    patientId?: number | null;
  }
) {
  const keys = [
    ...(data.roomId === null ? [] : [`${data.tenantId}:${data.slotDate}:room:${data.roomId}`]),
    ...(data.therapistId == null
      ? []
      : [`${data.tenantId}:${data.slotDate}:therapist:${data.therapistId}`]),
    ...(data.patientId == null
      ? []
      : [`${data.tenantId}:${data.slotDate}:patient:${data.patientId}`]),
  ].sort();

  for (const key of keys) {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`);
  }
}

async function createProvisionalPatient(tx: Transaction, data: ValidatedCreateAppointmentData) {
  const provisionalPatient = data.provisionalPatient;

  if (!provisionalPatient) {
    throw new Error('Provisional Patient details are required');
  }

  const mrn = await allocatePatientMrn(tx, data.tenantId);

  const [patient] = await tx
    .insert(patientTable)
    .values({
      tenantId: data.tenantId,
      mrn,
      firstName: provisionalPatient.firstName,
      middleName: provisionalPatient.middleName ?? null,
      lastName: provisionalPatient.lastName,
      gender: provisionalPatient.gender ?? null,
      dateOfBirth: provisionalPatient.dateOfBirth ?? null,
      bloodGroup: provisionalPatient.bloodGroup ?? null,
      maritalStatus: provisionalPatient.maritalStatus ?? null,
      phone: provisionalPatient.phone,
      alternatePhone: provisionalPatient.alternatePhone ?? null,
      email: provisionalPatient.email ?? null,
      addressLine1: provisionalPatient.addressLine1 ?? null,
      addressLine2: provisionalPatient.addressLine2 ?? null,
      city: provisionalPatient.city ?? null,
      stateId: provisionalPatient.stateId ?? null,
      countryId: provisionalPatient.countryId ?? null,
      postalCode: provisionalPatient.postalCode ?? null,
      nationalityId: provisionalPatient.nationalityId ?? null,
      languageId: provisionalPatient.languageId ?? null,
      religionId: provisionalPatient.religionId ?? null,
      race: provisionalPatient.race ?? null,
      ethnicGroup: provisionalPatient.ethnicGroup ?? null,
      emiratesId: provisionalPatient.emiratesId ?? null,
      emergencyContactName: provisionalPatient.emergencyContactName ?? null,
      emergencyContactRelationship: provisionalPatient.emergencyContactRelationship ?? null,
      emergencyContactGender: provisionalPatient.emergencyContactGender ?? null,
      emergencyContactPhone: provisionalPatient.emergencyContactPhone ?? null,
      registrationStatus: 'provisional',
      isActive: true,
    })
    .returning({ id: patientTable.id });

  return patient.id;
}

export type CreateAppointmentRepositoryResult =
  | { success: true; data: Appointment }
  | { success: false; outcome: 'invalid-reference'; invalidReferences: string[] }
  | { success: false; outcome: 'patient-inactive' }
  | { success: false; outcome: 'potential-patient-match'; patientMatches: PotentialPatientMatch[] }
  | {
      success: false;
      outcome:
        | 'slot-invalid'
        | 'slot-unavailable'
        | 'slot-past'
        | 'resource-unavailable'
        | 'patient-unavailable'
        | 'plan-session-unavailable';
    };

export type RescheduleAppointmentRepositoryResult =
  | { success: true; data: Appointment }
  | {
      success: false;
      outcome:
        | 'not-found'
        | 'ineligible'
        | 'no-change'
        | 'booking-path-mismatch'
        | 'invalid-reference'
        | 'slot-invalid'
        | 'slot-unavailable'
        | 'resource-unavailable'
        | 'patient-unavailable'
        | 'slot-past';
    };

export type CancelAppointmentRepositoryResult =
  | { success: true; data: Appointment }
  | {
      success: false;
      outcome: 'not-found' | 'ineligible' | 'invalid-reason' | 'cancelled-status-not-configured';
    };

export type UpdateAppointmentRepositoryResult =
  | { success: true; data: Appointment }
  | {
      success: false;
      outcome:
        | 'not-found'
        | 'ineligible'
        | 'therapist-past'
        | 'room-unavailable'
        | 'invalid-reference'
        | 'therapist-unskilled'
        | 'therapist-unavailable';
    };

type DeleteAppointmentRepositoryOutcome = 'deleted' | 'not-found' | 'ineligible' | 'has-visit';

export type SetAppointmentTreatmentRepositoryResult =
  | { success: true; data: Appointment }
  | {
      success: false;
      outcome:
        | 'not-found'
        | 'ineligible'
        | 'not-own'
        | 'treatment-invalid'
        | 'therapist-unskilled'
        | 'plan-session-unavailable';
    };

async function releasePlanSessionReservationForTerminalStatus(
  appointmentId: number,
  tenantId: string,
  statusCategory: AppointmentStatusCategory,
  tx: Transaction
) {
  if (statusCategory !== 'CANCELLED' && statusCategory !== 'NO_SHOW') return;

  await patientTreatmentPlanRepository.releaseReservationForAppointment(
    appointmentId,
    tenantId,
    tx
  );
}

async function createAppointment(
  data: ValidatedCreateAppointmentData
): Promise<CreateAppointmentRepositoryResult> {
  return db.transaction(async (tx) => {
    const invalidReferences: string[] = [];
    let slotContext: AppointmentSlotBookingContext | undefined;
    let planSessionContext: PlanSessionBookingContext | undefined;

    if (data.bookingPath === 'CONSULTATION') {
      slotContext = await getSlotBookingContext(
        data.tenantId,
        data.doctorId,
        data.doctorRotaId,
        data.slotDate,
        tx,
        true
      );

      if (!slotContext) invalidReferences.push('Doctor slot');

      const [mode] = await tx
        .select({ id: appointmentModeTable.id })
        .from(appointmentModeTable)
        .where(
          and(
            eq(appointmentModeTable.id, data.appointmentModeId),
            eq(appointmentModeTable.tenantId, data.tenantId),
            eq(appointmentModeTable.isDeleted, false)
          )
        )
        .for('update')
        .limit(1);
      if (!mode) invalidReferences.push('Appointment mode');

      const [type] = await tx
        .select({ id: appointmentTypeTable.id })
        .from(appointmentTypeTable)
        .where(
          and(
            eq(appointmentTypeTable.id, data.appointmentTypeId),
            eq(appointmentTypeTable.tenantId, data.tenantId),
            eq(appointmentTypeTable.isDeleted, false)
          )
        )
        .for('update')
        .limit(1);
      if (!type) invalidReferences.push('Appointment type');

      const [reason] = await tx
        .select({ id: appointmentReasonTable.id })
        .from(appointmentReasonTable)
        .where(
          and(
            eq(appointmentReasonTable.id, data.appointmentReasonId),
            eq(appointmentReasonTable.tenantId, data.tenantId),
            eq(appointmentReasonTable.isDeleted, false)
          )
        )
        .for('update')
        .limit(1);
      if (!reason) invalidReferences.push('Appointment reason');
    } else if (data.doctorId !== undefined) {
      const [doctor] = await tx
        .select({ id: doctorTable.id })
        .from(doctorTable)
        .where(
          and(
            eq(doctorTable.id, data.doctorId),
            eq(doctorTable.tenantId, data.tenantId),
            eq(doctorTable.isActive, true),
            eq(doctorTable.isDeleted, false)
          )
        )
        .for('update')
        .limit(1);
      if (!doctor) invalidReferences.push('Doctor');
    }

    if (data.bookingPath === 'PROCEDURE' && data.therapistId !== undefined) {
      const [therapist] = await tx
        .select({ id: therapistTable.id })
        .from(therapistTable)
        .where(
          and(
            eq(therapistTable.id, data.therapistId),
            eq(therapistTable.tenantId, data.tenantId),
            eq(therapistTable.isActive, true),
            eq(therapistTable.isDeleted, false)
          )
        )
        .for('update')
        .limit(1);
      if (!therapist) invalidReferences.push('Therapist');
    }

    if (data.bookingPath === 'PROCEDURE') {
      const [room] = await tx
        .select({ id: roomTable.id })
        .from(roomTable)
        .where(
          and(
            eq(roomTable.id, data.roomId),
            eq(roomTable.tenantId, data.tenantId),
            eq(roomTable.status, 'AVAILABLE'),
            eq(roomTable.isDeleted, false)
          )
        )
        .for('update')
        .limit(1);
      if (!room) invalidReferences.push('Room');
    }

    const [scheduledStatus] = await tx
      .select({ id: appointmentStatusTable.id })
      .from(appointmentStatusTable)
      .where(
        and(
          eq(appointmentStatusTable.tenantId, data.tenantId),
          eq(appointmentStatusTable.category, 'SCHEDULED'),
          eq(appointmentStatusTable.isSystem, true),
          eq(appointmentStatusTable.isDeleted, false)
        )
      )
      .for('update')
      .limit(1);
    if (!scheduledStatus) invalidReferences.push('Scheduled appointment status');

    if (invalidReferences.length > 0 || !scheduledStatus) {
      return { success: false, outcome: 'invalid-reference', invalidReferences };
    }

    if (data.bookingPath === 'CONSULTATION') {
      if (!slotContext || !isValidSlotSelection(slotContext, data.slotTimes)) {
        return { success: false, outcome: 'slot-invalid' };
      }

      if (
        !isCurrentOrFutureSlotSelection(
          data.slotDate,
          data.slotTimes[0],
          slotContext.durationMinutes,
          data.timeZone
        )
      ) {
        return { success: false, outcome: 'slot-past' };
      }

      const reserved = await getReservedSlotTimes(
        data.tenantId,
        data.doctorId,
        data.slotDate,
        data.slotTimes,
        { executor: tx }
      );

      if (reserved.length > 0) {
        return { success: false, outcome: 'slot-unavailable' };
      }
    } else {
      if (!isCurrentOrFutureProcedureTime(data.slotDate, data.startTime, data.timeZone)) {
        return { success: false, outcome: 'slot-past' };
      }

      await lockProcedureResources(tx, data);
      const unavailable = await getUnavailableProcedureResources(data, tx);

      if (
        unavailable.roomIds.includes(data.roomId) ||
        (data.therapistId !== undefined && unavailable.therapistIds.includes(data.therapistId))
      ) {
        return { success: false, outcome: 'resource-unavailable' };
      }
      if (unavailable.patientUnavailable) {
        return { success: false, outcome: 'patient-unavailable' };
      }
    }

    let patientId = data.patientId;

    if (patientId !== undefined) {
      const [patient] = await tx
        .select({
          id: patientTable.id,
          isActive: patientTable.isActive,
          registrationStatus: patientTable.registrationStatus,
        })
        .from(patientTable)
        .where(
          and(
            eq(patientTable.id, patientId),
            eq(patientTable.tenantId, data.tenantId),
            eq(patientTable.isDeleted, false)
          )
        )
        .for('update')
        .limit(1);

      if (!patient) {
        return {
          success: false,
          outcome: 'invalid-reference',
          invalidReferences: ['Patient'],
        };
      }

      if (!patient.isActive) {
        return { success: false, outcome: 'patient-inactive' };
      }

      if (data.bookingPath === 'PROCEDURE' && patient.registrationStatus !== 'registered') {
        return {
          success: false,
          outcome: 'invalid-reference',
          invalidReferences: ['Registered Patient'],
        };
      }
    } else {
      const provisionalPatient = data.provisionalPatient;

      if (!provisionalPatient) {
        return {
          success: false,
          outcome: 'invalid-reference',
          invalidReferences: ['Provisional Patient'],
        };
      }

      const patientMatches = await findPotentialPatientMatches(
        data.tenantId,
        provisionalPatient.firstName,
        provisionalPatient.lastName,
        provisionalPatient.phone,
        provisionalPatient.emiratesId,
        tx
      );

      if (patientMatches.length > 0) {
        return { success: false, outcome: 'potential-patient-match', patientMatches };
      }

      patientId = await createProvisionalPatient(tx, data);
    }

    if (patientId === undefined) {
      throw new Error('Appointment Patient could not be resolved');
    }

    if (data.bookingPath === 'PROCEDURE') {
      if (data.patientTreatmentPlanId !== undefined) {
        planSessionContext = await patientTreatmentPlanRepository.getPlanSessionForBooking(
          data.patientTreatmentPlanId,
          data.patientTreatmentPlanSessionId,
          patientId,
          data.tenantId,
          tx
        );

        if (!planSessionContext) {
          return { success: false, outcome: 'plan-session-unavailable' };
        }
      } else {
        const createdPlan = await patientTreatmentPlanRepository.createPlanFromTreatment(
          {
            tenantId: data.tenantId,
            patientId,
            treatmentId: data.treatmentId,
            totalSessions: data.totalSessions,
          },
          tx
        );
        planSessionContext = createdPlan.sessions.toSorted(
          (left, right) => left.sessionNumber - right.sessionNumber
        )[0];

        if (!planSessionContext) {
          throw new Error('Created Patient Treatment Plan has no Sessions');
        }
      }
    }

    const [counter] = await tx
      .insert(appointmentBookingNumberCounterTable)
      .values({ tenantId: data.tenantId, lastNumber: 1001 })
      .onConflictDoUpdate({
        target: appointmentBookingNumberCounterTable.tenantId,
        set: { lastNumber: sql`${appointmentBookingNumberCounterTable.lastNumber} + 1` },
      })
      .returning({ lastNumber: appointmentBookingNumberCounterTable.lastNumber });

    const consultationEndTime =
      data.bookingPath === 'CONSULTATION' && slotContext
        ? addMinutesToTime(data.slotTimes.at(-1) ?? data.slotTimes[0], slotContext.durationMinutes)
        : null;
    const [createdAppointment] = await tx
      .insert(appointmentTable)
      .values({
        tenantId: data.tenantId,
        bookingPath: data.bookingPath,
        bookingNumber: formatAppointmentBookingNumber(counter.lastNumber),
        patientId,
        doctorId: data.doctorId,
        appointmentModeId: data.bookingPath === 'CONSULTATION' ? data.appointmentModeId : undefined,
        appointmentTypeId: data.bookingPath === 'CONSULTATION' ? data.appointmentTypeId : undefined,
        appointmentReasonId:
          data.bookingPath === 'CONSULTATION' ? data.appointmentReasonId : undefined,
        appointmentStatusId: scheduledStatus.id,
        slotDate: data.slotDate,
        startTime: data.bookingPath === 'CONSULTATION' ? data.slotTimes[0] : data.startTime,
        endTime: data.bookingPath === 'CONSULTATION' ? consultationEndTime : data.endTime,
        rotaName: data.bookingPath === 'CONSULTATION' ? slotContext?.rotaName : undefined,
        remarks: data.remarks ?? null,
        treatmentId:
          data.bookingPath === 'PROCEDURE'
            ? (planSessionContext?.treatmentId ?? undefined)
            : undefined,
        treatmentSessionId:
          data.bookingPath === 'PROCEDURE'
            ? (planSessionContext?.treatmentSessionId ?? undefined)
            : undefined,
        patientTreatmentPlanId:
          data.bookingPath === 'PROCEDURE' ? planSessionContext?.patientTreatmentPlanId : undefined,
        patientTreatmentPlanSessionId:
          data.bookingPath === 'PROCEDURE'
            ? planSessionContext?.patientTreatmentPlanSessionId
            : undefined,
        therapistId: data.bookingPath === 'PROCEDURE' ? data.therapistId : undefined,
        roomId: data.bookingPath === 'PROCEDURE' ? data.roomId : undefined,
      })
      .returning({ id: appointmentTable.id });

    if (data.bookingPath === 'CONSULTATION') {
      await tx.insert(appointmentSlotReservationTable).values(
        data.slotTimes.map((slotTime) => ({
          tenantId: data.tenantId,
          appointmentId: createdAppointment.id,
          doctorId: data.doctorId,
          doctorRotaId: data.doctorRotaId,
          slotDate: data.slotDate,
          slotTime,
        }))
      );
    } else if (planSessionContext) {
      await patientTreatmentPlanRepository.reserveSession(
        planSessionContext.patientTreatmentPlanSessionId,
        createdAppointment.id,
        data.tenantId,
        tx
      );
    }

    const created = await getAppointmentById(createdAppointment.id, data.tenantId, tx);

    if (!created) {
      throw new Error('Created Appointment could not be read');
    }

    return { success: true, data: created };
  });
}

async function rescheduleAppointment(
  data: ValidatedRescheduleAppointmentData
): Promise<RescheduleAppointmentRepositoryResult> {
  return db.transaction(async (tx) => {
    const [currentRow] = await tx
      .select({
        id: appointmentTable.id,
        slotDate: appointmentTable.slotDate,
        endTime: appointmentTable.endTime,
        startTime: appointmentTable.startTime,
        doctorId: appointmentTable.doctorId,
        roomId: appointmentTable.roomId,
        therapistId: appointmentTable.therapistId,
        patientId: appointmentTable.patientId,
        bookingPath: appointmentTable.bookingPath,
        statusCategory: appointmentStatusTable.category,
      })
      .from(appointmentTable)
      .innerJoin(
        appointmentStatusTable,
        and(
          eq(appointmentStatusTable.id, appointmentTable.appointmentStatusId),
          eq(appointmentStatusTable.tenantId, appointmentTable.tenantId)
        )
      )
      .where(
        and(
          eq(appointmentTable.id, data.id),
          eq(appointmentTable.tenantId, data.tenantId),
          eq(appointmentTable.isDeleted, false)
        )
      )
      .for('update')
      .limit(1);

    if (!currentRow) return { success: false, outcome: 'not-found' };
    if (currentRow.statusCategory !== 'SCHEDULED' && currentRow.statusCategory !== 'CONFIRMED') {
      return { success: false, outcome: 'ineligible' };
    }
    if (currentRow.bookingPath !== data.bookingPath) {
      return { success: false, outcome: 'booking-path-mismatch' };
    }

    const [scheduledStatus] = await tx
      .select({ id: appointmentStatusTable.id })
      .from(appointmentStatusTable)
      .where(
        and(
          eq(appointmentStatusTable.tenantId, data.tenantId),
          eq(appointmentStatusTable.category, 'SCHEDULED'),
          eq(appointmentStatusTable.isSystem, true),
          eq(appointmentStatusTable.isDeleted, false)
        )
      )
      .for('update')
      .limit(1);

    if (!scheduledStatus) return { success: false, outcome: 'invalid-reference' };

    const now = new Date();

    if (data.bookingPath === 'PROCEDURE') {
      if (
        currentRow.slotDate === data.slotDate &&
        currentRow.startTime === data.startTime &&
        currentRow.endTime === data.endTime
      ) {
        return { success: false, outcome: 'no-change' };
      }

      if (!isCurrentOrFutureProcedureTime(data.slotDate, data.startTime, data.timeZone)) {
        return { success: false, outcome: 'slot-past' };
      }

      await lockProcedureResources(tx, {
        tenantId: data.tenantId,
        slotDate: data.slotDate,
        roomId: currentRow.roomId,
        therapistId: currentRow.therapistId,
        patientId: currentRow.patientId,
      });
      const unavailable = await getUnavailableProcedureResources(
        { ...data, patientId: currentRow.patientId },
        tx,
        data.id
      );

      if (
        (currentRow.roomId !== null && unavailable.roomIds.includes(currentRow.roomId)) ||
        (currentRow.therapistId !== null &&
          unavailable.therapistIds.includes(currentRow.therapistId))
      ) {
        return { success: false, outcome: 'resource-unavailable' };
      }
      if (unavailable.patientUnavailable) {
        return { success: false, outcome: 'patient-unavailable' };
      }

      await tx
        .update(appointmentTable)
        .set({
          slotDate: data.slotDate,
          endTime: data.endTime,
          startTime: data.startTime,
          rescheduleReason: data.rescheduleReason,
          modifiedOn: now,
          appointmentStatusId: scheduledStatus.id,
        })
        .where(
          and(
            eq(appointmentTable.id, data.id),
            eq(appointmentTable.tenantId, data.tenantId),
            eq(appointmentTable.isDeleted, false)
          )
        );
    } else {
      const current = await getAppointmentById(data.id, data.tenantId, tx);

      if (!current) return { success: false, outcome: 'not-found' };

      if (
        currentRow.slotDate === data.slotDate &&
        currentRow.doctorId === data.doctorId &&
        current.doctorRotaId === data.doctorRotaId &&
        current.slots.map((slot) => slot.slotTime).join(',') === data.slotTimes.join(',')
      ) {
        return { success: false, outcome: 'no-change' };
      }

      const slotContext = await getSlotBookingContext(
        data.tenantId,
        data.doctorId,
        data.doctorRotaId,
        data.slotDate,
        tx,
        true
      );

      if (!slotContext) return { success: false, outcome: 'invalid-reference' };
      if (!isValidSlotSelection(slotContext, data.slotTimes)) {
        return { success: false, outcome: 'slot-invalid' };
      }
      if (
        !isCurrentOrFutureSlotSelection(
          data.slotDate,
          data.slotTimes[0],
          slotContext.durationMinutes,
          data.timeZone
        )
      ) {
        return { success: false, outcome: 'slot-past' };
      }

      const reserved = await getReservedSlotTimes(
        data.tenantId,
        data.doctorId,
        data.slotDate,
        data.slotTimes,
        { executor: tx, excludeAppointmentId: data.id }
      );

      if (reserved.length > 0) return { success: false, outcome: 'slot-unavailable' };

      await tx
        .update(appointmentSlotReservationTable)
        .set({ isDeleted: true, deletedOn: now, modifiedOn: now })
        .where(
          and(
            eq(appointmentSlotReservationTable.appointmentId, data.id),
            eq(appointmentSlotReservationTable.tenantId, data.tenantId),
            eq(appointmentSlotReservationTable.isDeleted, false)
          )
        );

      await tx.insert(appointmentSlotReservationTable).values(
        data.slotTimes.map((slotTime) => ({
          tenantId: data.tenantId,
          appointmentId: data.id,
          doctorId: data.doctorId,
          doctorRotaId: data.doctorRotaId,
          slotDate: data.slotDate,
          slotTime,
        }))
      );

      const endTime = addMinutesToTime(
        data.slotTimes.at(-1) ?? data.slotTimes[0],
        slotContext.durationMinutes
      );

      await tx
        .update(appointmentTable)
        .set({
          endTime,
          slotDate: data.slotDate,
          doctorId: data.doctorId,
          startTime: data.slotTimes[0],
          rotaName: slotContext.rotaName,
          rescheduleReason: data.rescheduleReason,
          modifiedOn: now,
          appointmentStatusId: scheduledStatus.id,
        })
        .where(
          and(
            eq(appointmentTable.id, data.id),
            eq(appointmentTable.tenantId, data.tenantId),
            eq(appointmentTable.isDeleted, false)
          )
        );
    }

    const updated = await getAppointmentById(data.id, data.tenantId, tx);
    if (!updated) throw new Error('Rescheduled Appointment could not be read');

    return { success: true, data: updated };
  });
}

async function cancelAppointment(
  data: ValidatedCancelAppointmentData
): Promise<CancelAppointmentRepositoryResult> {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select({
        id: appointmentTable.id,
        statusCategory: appointmentStatusTable.category,
      })
      .from(appointmentTable)
      .innerJoin(
        appointmentStatusTable,
        and(
          eq(appointmentStatusTable.id, appointmentTable.appointmentStatusId),
          eq(appointmentStatusTable.tenantId, appointmentTable.tenantId)
        )
      )
      .where(
        and(
          eq(appointmentTable.id, data.id),
          eq(appointmentTable.tenantId, data.tenantId),
          eq(appointmentTable.isDeleted, false)
        )
      )
      .for('update')
      .limit(1);

    if (!current) return { success: false, outcome: 'not-found' };
    if (current.statusCategory !== 'SCHEDULED' && current.statusCategory !== 'CONFIRMED') {
      return { success: false, outcome: 'ineligible' };
    }

    const [cancellationReason] = await tx
      .select({ id: appointmentCancelledReasonTable.id })
      .from(appointmentCancelledReasonTable)
      .where(
        and(
          eq(appointmentCancelledReasonTable.id, data.appointmentCancelledReasonId),
          eq(appointmentCancelledReasonTable.tenantId, data.tenantId),
          eq(appointmentCancelledReasonTable.isDeleted, false)
        )
      )
      .for('update')
      .limit(1);

    if (!cancellationReason) return { success: false, outcome: 'invalid-reason' };

    const [cancelledStatus] = await tx
      .select({ id: appointmentStatusTable.id })
      .from(appointmentStatusTable)
      .where(
        and(
          eq(appointmentStatusTable.tenantId, data.tenantId),
          eq(appointmentStatusTable.category, 'CANCELLED'),
          eq(appointmentStatusTable.isSystem, true),
          eq(appointmentStatusTable.isDeleted, false)
        )
      )
      .for('update')
      .limit(1);

    if (!cancelledStatus) {
      return { success: false, outcome: 'cancelled-status-not-configured' };
    }

    const cancelledAt = new Date();

    await releasePlanSessionReservationForTerminalStatus(data.id, data.tenantId, 'CANCELLED', tx);

    await tx
      .update(appointmentSlotReservationTable)
      .set({ isDeleted: true, deletedOn: cancelledAt, modifiedOn: cancelledAt })
      .where(
        and(
          eq(appointmentSlotReservationTable.appointmentId, data.id),
          eq(appointmentSlotReservationTable.tenantId, data.tenantId),
          eq(appointmentSlotReservationTable.isDeleted, false)
        )
      );

    await tx
      .update(appointmentTable)
      .set({
        cancelledAt,
        modifiedOn: cancelledAt,
        appointmentStatusId: cancelledStatus.id,
        appointmentCancelledReasonId: cancellationReason.id,
      })
      .where(
        and(
          eq(appointmentTable.id, data.id),
          eq(appointmentTable.tenantId, data.tenantId),
          eq(appointmentTable.isDeleted, false)
        )
      );

    const cancelled = await getAppointmentById(data.id, data.tenantId, tx);
    if (!cancelled) throw new Error('Cancelled Appointment could not be read');

    return { success: true, data: cancelled };
  });
}

/**
 * Whether the Therapist has the Therapist Skill the Treatment needs: its Session template's, or
 * else its own. Without a template id the first one counts, as for a new Plan. Call it with the
 * Appointment locked, so neither half of the pair can change before it is written.
 */
async function hasRequiredTherapistSkill(
  tx: Transaction,
  {
    tenantId,
    treatmentId,
    therapistId,
    treatmentSessionId,
  }: {
    tenantId: string;
    treatmentId: number;
    therapistId: number;
    treatmentSessionId?: number | null;
  }
) {
  const [[treatment], [template]] = [
    await tx
      .select({ skillId: treatmentTable.therapistSkillId })
      .from(treatmentTable)
      .where(
        and(
          eq(treatmentTable.id, treatmentId),
          eq(treatmentTable.tenantId, tenantId),
          eq(treatmentTable.isDeleted, false)
        )
      )
      .limit(1),
    treatmentSessionId === null
      ? []
      : await tx
          .select({ skillId: treatmentSessionTable.therapistSkillId })
          .from(treatmentSessionTable)
          .where(
            and(
              eq(treatmentSessionTable.treatmentId, treatmentId),
              eq(treatmentSessionTable.tenantId, tenantId),
              eq(treatmentSessionTable.isDeleted, false),
              treatmentSessionId === undefined
                ? undefined
                : eq(treatmentSessionTable.id, treatmentSessionId)
            )
          )
          .orderBy(asc(treatmentSessionTable.sessionNumber))
          .limit(1),
  ];
  const skillId = template?.skillId ?? treatment?.skillId ?? null;

  if (skillId === null) return true;

  const [assignment] = await tx
    .select({ id: therapistSkillAssignmentTable.id })
    .from(therapistSkillAssignmentTable)
    .innerJoin(
      therapistSkillTable,
      and(
        eq(therapistSkillTable.id, therapistSkillAssignmentTable.therapistSkillId),
        eq(therapistSkillTable.isDeleted, false)
      )
    )
    .where(
      and(
        eq(therapistSkillAssignmentTable.tenantId, tenantId),
        eq(therapistSkillAssignmentTable.therapistId, therapistId),
        eq(therapistSkillAssignmentTable.therapistSkillId, skillId)
      )
    )
    .limit(1);

  return assignment !== undefined;
}

/**
 * Sets the Treatment of an Appointment, for its own Doctor or a Tenant Admin. A Consultation only
 * records it. A Procedure delivers a Session, so its reservation moves to the new Treatment's
 * Plan: the given Session of a current Plan, or the first of a new one. The Plan it replaces is
 * stopped when nothing else uses it. The booked time, Room and Therapist do not change. Without a
 * Treatment, only the Notes for Therapist change.
 */
async function setAppointmentTreatment(
  data: ValidatedSetAppointmentTreatmentData
): Promise<SetAppointmentTreatmentRepositoryResult> {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select({
        doctorId: appointmentTable.doctorId,
        patientId: appointmentTable.patientId,
        therapistId: appointmentTable.therapistId,
        bookingPath: appointmentTable.bookingPath,
        planId: appointmentTable.patientTreatmentPlanId,
        statusCategory: appointmentStatusTable.category,
      })
      .from(appointmentTable)
      .innerJoin(
        appointmentStatusTable,
        and(
          eq(appointmentStatusTable.id, appointmentTable.appointmentStatusId),
          eq(appointmentStatusTable.tenantId, appointmentTable.tenantId)
        )
      )
      .where(
        and(
          eq(appointmentTable.id, data.id),
          eq(appointmentTable.tenantId, data.tenantId),
          eq(appointmentTable.isDeleted, false)
        )
      )
      .for('update', { of: appointmentTable })
      .limit(1);

    if (!current || current.bookingPath !== data.bookingPath) {
      return { success: false, outcome: 'not-found' };
    }
    if (data.doctorId !== undefined && current.doctorId !== data.doctorId) {
      return { success: false, outcome: 'not-own' };
    }
    if (current.statusCategory !== 'SCHEDULED' && current.statusCategory !== 'CONFIRMED') {
      return { success: false, outcome: 'ineligible' };
    }

    if (data.treatmentId === undefined) {
      await tx
        .update(appointmentTable)
        .set({ modifiedOn: new Date(), notesForTherapist: data.notesForTherapist })
        .where(and(eq(appointmentTable.id, data.id), eq(appointmentTable.tenantId, data.tenantId)));

      const noted = await getAppointmentById(data.id, data.tenantId, tx);
      if (!noted) throw new Error('Updated Appointment could not be read');

      return { success: true, data: noted };
    }

    const [treatment] = await tx
      .select({ id: treatmentTable.id })
      .from(treatmentTable)
      .where(
        and(
          eq(treatmentTable.id, data.treatmentId),
          eq(treatmentTable.tenantId, data.tenantId),
          eq(treatmentTable.isDeleted, false)
        )
      )
      .for('update')
      .limit(1);

    if (!treatment) return { success: false, outcome: 'treatment-invalid' };

    let planSession: PlanSessionBookingContext | undefined;

    if (current.bookingPath === 'PROCEDURE') {
      if (data.planSession) {
        planSession = await patientTreatmentPlanRepository.getPlanSessionForBooking(
          data.planSession.planId,
          data.planSession.sessionId,
          current.patientId,
          data.tenantId,
          tx
        );

        if (!planSession) return { success: false, outcome: 'plan-session-unavailable' };
      }

      // Checked before a new Plan is created, since returning here keeps what was written.
      if (
        current.therapistId !== null &&
        !(await hasRequiredTherapistSkill(tx, {
          tenantId: data.tenantId,
          treatmentId: data.treatmentId,
          therapistId: current.therapistId,
          treatmentSessionId: planSession?.treatmentSessionId,
        }))
      ) {
        return { success: false, outcome: 'therapist-unskilled' };
      }

      if (!planSession) {
        const plan = await patientTreatmentPlanRepository.createPlanFromTreatment(
          {
            tenantId: data.tenantId,
            patientId: current.patientId,
            treatmentId: data.treatmentId,
            totalSessions: data.totalSessions,
          },
          tx
        );
        planSession = plan.sessions.toSorted(
          (left, right) => left.sessionNumber - right.sessionNumber
        )[0];

        if (!planSession) throw new Error('Created Patient Treatment Plan has no Sessions');
      }

      await patientTreatmentPlanRepository.releaseReservationForAppointment(
        data.id,
        data.tenantId,
        tx
      );
    }

    await tx
      .update(appointmentTable)
      .set({
        modifiedOn: new Date(),
        treatmentId: data.treatmentId,
        // Left out of the update, and so kept, when undefined.
        notesForTherapist: data.notesForTherapist,
        treatmentSessionId: planSession?.treatmentSessionId ?? null,
        patientTreatmentPlanId: planSession?.patientTreatmentPlanId ?? null,
        patientTreatmentPlanSessionId: planSession?.patientTreatmentPlanSessionId ?? null,
      })
      .where(and(eq(appointmentTable.id, data.id), eq(appointmentTable.tenantId, data.tenantId)));

    if (planSession) {
      await patientTreatmentPlanRepository.reserveSession(
        planSession.patientTreatmentPlanSessionId,
        data.id,
        data.tenantId,
        tx
      );
    }
    if (current.planId !== null && current.planId !== planSession?.patientTreatmentPlanId) {
      await patientTreatmentPlanRepository.stopUnusedPlan(current.planId, data.tenantId, tx);
    }

    const updated = await getAppointmentById(data.id, data.tenantId, tx);
    if (!updated) throw new Error('Updated Appointment could not be read');

    return { success: true, data: updated };
  });
}

/** Whether each newly assigned Doctor, Room and Therapist can still be assigned, locking them. */
async function lockAssignableResources(
  tx: Transaction,
  {
    roomId,
    doctorId,
    tenantId,
    therapistId,
  }: {
    roomId?: number;
    doctorId?: number | null;
    tenantId: string;
    therapistId?: number;
  }
) {
  if (doctorId != null) {
    const [doctor] = await tx
      .select({ id: doctorTable.id })
      .from(doctorTable)
      .where(
        and(
          eq(doctorTable.id, doctorId),
          eq(doctorTable.tenantId, tenantId),
          eq(doctorTable.isActive, true),
          eq(doctorTable.isDeleted, false)
        )
      )
      .for('update')
      .limit(1);
    if (!doctor) return false;
  }

  if (therapistId !== undefined) {
    const [therapist] = await tx
      .select({ id: therapistTable.id })
      .from(therapistTable)
      .where(
        and(
          eq(therapistTable.id, therapistId),
          eq(therapistTable.tenantId, tenantId),
          eq(therapistTable.isActive, true),
          eq(therapistTable.isDeleted, false)
        )
      )
      .for('update')
      .limit(1);
    if (!therapist) return false;
  }

  if (roomId !== undefined) {
    const [room] = await tx
      .select({ id: roomTable.id })
      .from(roomTable)
      .where(
        and(
          eq(roomTable.id, roomId),
          eq(roomTable.tenantId, tenantId),
          eq(roomTable.status, 'AVAILABLE'),
          eq(roomTable.isDeleted, false)
        )
      )
      .for('update')
      .limit(1);
    if (!room) return false;
  }

  return true;
}

/**
 * Edits the details of an Appointment that neither rescheduling nor setting its Treatment
 * changes, and so keeps its status. A new Room or Therapist must be free for the booked time.
 */
async function updateAppointment(
  data: ValidatedUpdateAppointmentData
): Promise<UpdateAppointmentRepositoryResult> {
  const { id, tenantId, timeZone, ...changes } = data;

  return db.transaction(async (tx) => {
    const [current] = await tx
      .select({
        roomId: appointmentTable.roomId,
        endTime: appointmentTable.endTime,
        doctorId: appointmentTable.doctorId,
        slotDate: appointmentTable.slotDate,
        startTime: appointmentTable.startTime,
        therapistId: appointmentTable.therapistId,
        treatmentId: appointmentTable.treatmentId,
        statusCategory: appointmentStatusTable.category,
        treatmentSessionId: appointmentTable.treatmentSessionId,
      })
      .from(appointmentTable)
      .innerJoin(
        appointmentStatusTable,
        and(
          eq(appointmentStatusTable.id, appointmentTable.appointmentStatusId),
          eq(appointmentStatusTable.tenantId, appointmentTable.tenantId)
        )
      )
      .where(
        and(
          eq(appointmentTable.id, id),
          eq(appointmentTable.tenantId, tenantId),
          eq(appointmentTable.isDeleted, false)
        )
      )
      .for('update', { of: appointmentTable })
      .limit(1);

    if (!current) return { success: false, outcome: 'not-found' };
    if (current.statusCategory !== 'SCHEDULED' && current.statusCategory !== 'CONFIRMED') {
      return { success: false, outcome: 'ineligible' };
    }

    const { slotDate, startTime, endTime } = current;
    const roomId = changes.roomId === current.roomId ? undefined : changes.roomId;
    const doctorId = changes.doctorId === current.doctorId ? undefined : changes.doctorId;
    const therapistId =
      changes.therapistId === current.therapistId ? undefined : changes.therapistId;

    if (!(await lockAssignableResources(tx, { roomId, doctorId, tenantId, therapistId }))) {
      return { success: false, outcome: 'invalid-reference' };
    }
    if (
      therapistId !== undefined &&
      current.treatmentId !== null &&
      !(await hasRequiredTherapistSkill(tx, {
        tenantId,
        therapistId,
        treatmentId: current.treatmentId,
        treatmentSessionId: current.treatmentSessionId,
      }))
    ) {
      return { success: false, outcome: 'therapist-unskilled' };
    }

    if ((roomId !== undefined || therapistId !== undefined) && startTime && endTime) {
      if (
        therapistId !== undefined &&
        !isCurrentOrFutureProcedureTime(slotDate, startTime, timeZone)
      ) {
        return { success: false, outcome: 'therapist-past' };
      }

      await lockProcedureResources(tx, { tenantId, slotDate, therapistId, roomId: roomId ?? null });
      const unavailable = await getUnavailableProcedureResources(
        { tenantId, slotDate, startTime, endTime },
        tx,
        id
      );

      if (roomId !== undefined && unavailable.roomIds.includes(roomId)) {
        return { success: false, outcome: 'room-unavailable' };
      }
      if (therapistId !== undefined && unavailable.therapistIds.includes(therapistId)) {
        return { success: false, outcome: 'therapist-unavailable' };
      }
    }

    await tx
      .update(appointmentTable)
      .set({ ...changes, modifiedOn: new Date() })
      .where(and(eq(appointmentTable.id, id), eq(appointmentTable.tenantId, tenantId)));

    const updated = await getAppointmentById(id, tenantId, tx);
    if (!updated) throw new Error('Updated Appointment could not be read');

    return { success: true, data: updated };
  });
}

/**
 * Removes an Appointment, freeing its Doctor Slots and its Patient Treatment Plan Session. The
 * Plan itself stays, as it does on cancellation, so the Session can be booked again.
 */
async function deleteAppointment(
  id: number,
  tenantId: string
): Promise<DeleteAppointmentRepositoryOutcome> {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select({
        statusCategory: appointmentStatusTable.category,
      })
      .from(appointmentTable)
      .innerJoin(
        appointmentStatusTable,
        and(
          eq(appointmentStatusTable.id, appointmentTable.appointmentStatusId),
          eq(appointmentStatusTable.tenantId, appointmentTable.tenantId)
        )
      )
      .where(
        and(
          eq(appointmentTable.id, id),
          eq(appointmentTable.tenantId, tenantId),
          eq(appointmentTable.isDeleted, false)
        )
      )
      .for('update', { of: appointmentTable })
      .limit(1);

    if (!current) return 'not-found';
    if (current.statusCategory === 'CHECKED_IN' || current.statusCategory === 'COMPLETED') {
      return 'ineligible';
    }

    // A cancelled Visit still refers to its Appointment, whose status is Cancelled by then.
    const [visit] = await tx
      .select({ id: visitTable.id })
      .from(visitTable)
      .where(
        and(
          eq(visitTable.appointmentId, id),
          eq(visitTable.tenantId, tenantId),
          eq(visitTable.isDeleted, false)
        )
      )
      .limit(1);

    if (visit) return 'has-visit';

    const deletedOn = new Date();
    const removal = { deletedOn, isDeleted: true, modifiedOn: deletedOn };

    await patientTreatmentPlanRepository.releaseReservationForAppointment(id, tenantId, tx);
    await tx
      .update(appointmentSlotReservationTable)
      .set(removal)
      .where(
        and(
          eq(appointmentSlotReservationTable.appointmentId, id),
          eq(appointmentSlotReservationTable.tenantId, tenantId),
          eq(appointmentSlotReservationTable.isDeleted, false)
        )
      );
    await tx
      .update(appointmentTable)
      .set(removal)
      .where(and(eq(appointmentTable.id, id), eq(appointmentTable.tenantId, tenantId)));

    return 'deleted';
  });
}

export const appointmentRepository = {
  cancelAppointment,
  deleteAppointment,
  updateAppointment,
  getAppointments,
  createAppointment,
  rescheduleAppointment,
  getAppointmentById,
  hasVisitWithDoctor,
  setAppointmentTreatment,
  getReservedSlotTimes,
  getUnavailableProcedureResources,
  getOpenConsultations,
  getSlotBookingContext,
  findPotentialPatientMatches,
  releasePlanSessionReservationForTerminalStatus,
  getAppointmentByBookingNumber,
};
