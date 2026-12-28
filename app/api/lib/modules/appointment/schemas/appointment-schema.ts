import { z } from 'zod';

import {
  createPatientSchema,
  emiratesIdSchema,
  getPatientPhoneErrors,
} from '../../patient/schemas/patient-schema';
import type { PatientRegistrationStatus } from '../../patient/schemas/patient-schema';
import {
  APPOINTMENT_STATUS_CATEGORIES,
  type AppointmentStatusCategory,
} from '../../appointment-status/schemas/appointment-status-schema';
import type {
  TreatmentSessionSummary,
  TreatmentSummary,
} from '../../treatment/schemas/treatment-schema';

const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
export const bookingPathValues = ['CONSULTATION', 'PROCEDURE'] as const;

const tenantIdSchema = z
  .string({ error: 'Tenant ID is required' })
  .trim()
  .min(1, 'Tenant ID cannot be empty');

const positiveIdSchema = (fieldName: string) =>
  z.coerce
    .number({ error: `${fieldName} is required` })
    .int(`${fieldName} must be an integer`)
    .positive(`${fieldName} must be positive`);

const totalSessionsSchema = z
  .number({ error: 'Total Sessions must be a number' })
  .int('Total Sessions must be an integer')
  .positive('Total Sessions must be positive');

function toIsoDate(value: string) {
  const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec(value);

  if (!match) {
    return undefined;
  }

  const [, dayText, monthText, yearText] = match;
  const day = Number(dayText);
  const month = Number(monthText);
  const year = Number(yearText);
  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return undefined;
  }

  return `${yearText}-${monthText}-${dayText}`;
}

export function formatAppointmentDate(isoDate: string) {
  const [year, month, day] = isoDate.split('-');
  return `${day}-${month}-${year}`;
}

const appointmentDateSchema = (fieldName: string) =>
  z
    .string({ error: `${fieldName} is required` })
    .trim()
    .min(1, `${fieldName} is required`)
    .transform((value, context) => {
      const isoDate = toIsoDate(value);

      if (!isoDate) {
        context.addIssue({ code: 'custom', message: `${fieldName} must be in DD-MM-YYYY format` });
        return z.NEVER;
      }

      return isoDate;
    });

const slotDateSchema = appointmentDateSchema('Slot date');
const fromDateSchema = appointmentDateSchema('From date');

const slotTimeSchema = z
  .string({ error: 'Slot time is required' })
  .trim()
  .regex(timePattern, 'Slot time must be in HH:mm format');

const appointmentTimeSchema = (fieldName: string) =>
  z
    .string({ error: `${fieldName} is required` })
    .trim()
    .regex(timePattern, `${fieldName} must be in HH:mm format`);

const rescheduleReasonSchema = z
  .string({ error: 'Rescheduling reason is required' })
  .trim()
  .min(1, 'Rescheduling reason is required')
  .max(500, 'Rescheduling reason must be at most 500 characters');

const patientShape = createPatientSchema.shape;

const provisionalPatientSchema = z
  .object({
    firstName: patientShape.firstName,
    middleName: patientShape.middleName,
    lastName: patientShape.lastName,
    gender: patientShape.gender.optional(),
    dateOfBirth: patientShape.dateOfBirth.optional(),
    bloodGroup: patientShape.bloodGroup,
    maritalStatus: patientShape.maritalStatus,
    phone: patientShape.phone,
    alternatePhone: patientShape.alternatePhone,
    email: patientShape.email,
    addressLine1: patientShape.addressLine1,
    addressLine2: patientShape.addressLine2,
    city: patientShape.city,
    stateId: patientShape.stateId,
    countryId: patientShape.countryId,
    postalCode: patientShape.postalCode,
    nationalityId: patientShape.nationalityId,
    languageId: patientShape.languageId,
    religionId: patientShape.religionId,
    race: patientShape.race,
    ethnicGroup: patientShape.ethnicGroup,
    // Emirates ID only — no identity documents. A booking is usually a phone
    // call, and nobody reads out a passport's issuing country and expiry date
    // down the phone. Documents belong at registration or check-in (ADR 0042).
    emiratesId: emiratesIdSchema,
    emergencyContactName: patientShape.emergencyContactName,
    emergencyContactRelationship: patientShape.emergencyContactRelationship,
    emergencyContactGender: patientShape.emergencyContactGender,
    emergencyContactPhone: patientShape.emergencyContactPhone,
  })
  .strict()
  .refine((data) => data.stateId === undefined || data.countryId !== undefined, {
    message: 'Patient country ID is required when state ID is provided',
    path: ['countryId'],
  })
  // Same phone country rule as Patient Registration, so a booking saves the
  // same +<code><number> format the duplicate check compares against.
  .superRefine((data, ctx) => {
    for (const { path, message } of getPatientPhoneErrors(data)) {
      ctx.addIssue({ code: 'custom', message, path: [path] });
    }
  });

const commonAppointmentShape = {
  slotDate: slotDateSchema,
  remarks: z
    .string()
    .trim()
    .max(1000, 'Remarks must be at most 1000 characters')
    .transform((remarks) => (remarks === '' ? undefined : remarks))
    .optional(),
};

const createConsultationAppointmentSchema = z
  .object({
    ...commonAppointmentShape,
    bookingPath: z.literal('CONSULTATION'),
    patientId: positiveIdSchema('Patient ID').optional(),
    provisionalPatient: provisionalPatientSchema.optional(),
    doctorId: positiveIdSchema('Doctor ID'),
    appointmentModeId: positiveIdSchema('Appointment mode ID'),
    appointmentTypeId: positiveIdSchema('Appointment type ID'),
    appointmentReasonId: positiveIdSchema('Appointment reason ID'),
    doctorRotaId: positiveIdSchema('Doctor rota ID'),
    slotTimes: z
      .array(slotTimeSchema, { error: 'Slot times are required' })
      .min(1, 'At least one slot time is required')
      .refine((times) => new Set(times).size === times.length, 'Slot times must be unique'),
  })
  .strict();

const procedureAppointmentShape = {
  ...commonAppointmentShape,
  bookingPath: z.literal('PROCEDURE'),
  patientId: positiveIdSchema('Patient ID').optional(),
  provisionalPatient: provisionalPatientSchema.optional(),
  doctorId: positiveIdSchema('Doctor ID').optional(),
  roomId: positiveIdSchema('Room ID'),
  therapistId: positiveIdSchema('Therapist ID'),
  startTime: appointmentTimeSchema('Start time'),
  endTime: appointmentTimeSchema('End time'),
};

const procedureAppointmentBaseSchema = z.object(procedureAppointmentShape).strict();

type ProcedureAppointmentBaseInput = Omit<
  z.infer<typeof procedureAppointmentBaseSchema>,
  'patientId' | 'provisionalPatient'
>;
type ProcedurePatientInput =
  | { patientId: number; provisionalPatient?: never }
  | { patientId?: never; provisionalPatient: z.infer<typeof provisionalPatientSchema> };
type ExistingPlanProcedureAppointmentInput = ProcedureAppointmentBaseInput & {
  patientId: number;
  patientTreatmentPlanId: number;
  patientTreatmentPlanSessionId: number;
  treatmentId?: never;
  totalSessions?: never;
  provisionalPatient?: never;
  treatmentSessionId?: never;
};
type CatalogueProcedureAppointmentInput = ProcedureAppointmentBaseInput &
  ProcedurePatientInput & {
    patientTreatmentPlanId?: never;
    patientTreatmentPlanSessionId?: never;
    treatmentId: number;
    totalSessions?: number;
    treatmentSessionId?: never;
  };

const createProcedureAppointmentSchema = z
  .object({
    ...procedureAppointmentBaseSchema.shape,
    patientTreatmentPlanId: positiveIdSchema('Patient Treatment Plan ID').optional(),
    patientTreatmentPlanSessionId: positiveIdSchema('Patient Treatment Plan Session ID').optional(),
    treatmentId: positiveIdSchema('Treatment ID').optional(),
    totalSessions: totalSessionsSchema.optional(),
  })
  .strict()
  .superRefine((data, context) => {
    const hasAnyExistingPlanSelection =
      data.patientTreatmentPlanId !== undefined || data.patientTreatmentPlanSessionId !== undefined;
    const hasCompleteExistingPlanSelection =
      data.patientTreatmentPlanId !== undefined && data.patientTreatmentPlanSessionId !== undefined;
    const hasAnyCatalogueSelection =
      data.treatmentId !== undefined || data.totalSessions !== undefined;
    const hasCompleteCatalogueSelection = data.treatmentId !== undefined;

    if ((data.patientId === undefined) === (data.provisionalPatient === undefined)) {
      context.addIssue({
        code: 'custom',
        path: ['patientId'],
        message: 'Exactly one of patientId or provisionalPatient is required',
      });
    }

    if (hasAnyExistingPlanSelection && data.provisionalPatient !== undefined) {
      context.addIssue({
        code: 'custom',
        path: ['patientTreatmentPlanId'],
        message: 'An existing Patient is required for a Patient Treatment Plan Session',
      });
    }

    if (
      (hasCompleteExistingPlanSelection && !hasAnyCatalogueSelection) ||
      (hasCompleteCatalogueSelection && !hasAnyExistingPlanSelection)
    ) {
      return;
    }

    context.addIssue({
      code: 'custom',
      path: ['treatmentId'],
      message: 'Exactly one complete Procedure treatment selection is required',
    });
  })
  .transform(
    (data) => data as ExistingPlanProcedureAppointmentInput | CatalogueProcedureAppointmentInput
  );

const rescheduleConsultationAppointmentSchema = z
  .object({
    bookingPath: z.literal('CONSULTATION'),
    rescheduleReason: rescheduleReasonSchema,
    doctorId: positiveIdSchema('Doctor ID'),
    slotDate: slotDateSchema,
    doctorRotaId: positiveIdSchema('Doctor rota ID'),
    slotTimes: z
      .array(slotTimeSchema, { error: 'Slot times are required' })
      .min(1, 'At least one slot time is required')
      .refine((times) => new Set(times).size === times.length, 'Slot times must be unique'),
  })
  .strict();

const rescheduleProcedureAppointmentSchema = z
  .object({
    bookingPath: z.literal('PROCEDURE'),
    rescheduleReason: rescheduleReasonSchema,
    slotDate: slotDateSchema,
    startTime: appointmentTimeSchema('Start time'),
    endTime: appointmentTimeSchema('End time'),
  })
  .strict();

export const rescheduleAppointmentSchema = z
  .discriminatedUnion('bookingPath', [
    rescheduleConsultationAppointmentSchema,
    rescheduleProcedureAppointmentSchema,
  ])
  .superRefine((data, context) => {
    if (data.bookingPath === 'PROCEDURE' && data.endTime <= data.startTime) {
      context.addIssue({
        code: 'custom',
        path: ['endTime'],
        message: 'End time must be after start time',
      });
    }
  });

export const cancelAppointmentSchema = z
  .object({
    appointmentCancelledReasonId: positiveIdSchema('Appointment cancelled reason ID'),
  })
  .strict();

export const setAppointmentTreatmentSchema = z
  .object({
    // Omitted to keep the Treatment and change only its Notes for Therapist.
    treatmentId: positiveIdSchema('Treatment ID').optional(),
    totalSessions: totalSessionsSchema.optional(),
    notesForTherapist: z
      .string()
      .trim()
      .max(1000, 'Notes for Therapist must be at most 1000 characters')
      .transform((notes) => (notes === '' ? null : notes))
      .nullable()
      .optional(),
  })
  .strict()
  .refine((data) => data.treatmentId !== undefined || data.notesForTherapist !== undefined, {
    message: 'Treatment ID or Notes for Therapist is required',
  })
  .refine((data) => data.treatmentId !== undefined || data.totalSessions === undefined, {
    message: 'Total Sessions applies only with a Treatment ID',
  });

// Only the details that neither Appointment Rescheduling nor Appointment Treatment changes. Which
// of them apply depends on the Booking Path of the Appointment, so the validator checks that.
export const updateAppointmentSchema = z
  .object({
    remarks: z
      .string()
      .trim()
      .max(1000, 'Remarks must be at most 1000 characters')
      .transform((remarks) => (remarks === '' ? null : remarks))
      .nullable()
      .optional(),
    roomId: positiveIdSchema('Room ID').optional(),
    doctorId: positiveIdSchema('Doctor ID').nullable().optional(),
    therapistId: positiveIdSchema('Therapist ID').optional(),
    appointmentTypeId: positiveIdSchema('Appointment type ID').optional(),
    appointmentReasonId: positiveIdSchema('Appointment reason ID').optional(),
  })
  .strict()
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: 'At least one field is required',
  });

export const createAppointmentSchema = z
  .discriminatedUnion('bookingPath', [
    createConsultationAppointmentSchema,
    createProcedureAppointmentSchema,
  ])
  .superRefine((data, context) => {
    if (
      data.bookingPath === 'CONSULTATION' &&
      (data.patientId === undefined) === (data.provisionalPatient === undefined)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['patientId'],
        message: 'Exactly one of patientId or provisionalPatient is required',
      });
    }

    if (data.bookingPath === 'PROCEDURE' && data.endTime <= data.startTime) {
      context.addIssue({
        code: 'custom',
        path: ['endTime'],
        message: 'End time must be after start time',
      });
    }
  });

export const appointmentTenantIdSchema = tenantIdSchema;

export const procedureResourceAvailabilitySchema = z
  .object({
    slotDate: slotDateSchema,
    startTime: appointmentTimeSchema('Start time'),
    endTime: appointmentTimeSchema('End time'),
    patientId: positiveIdSchema('Patient ID').optional(),
  })
  .strict()
  .refine((data) => data.endTime > data.startTime, {
    path: ['endTime'],
    message: 'End time must be after start time',
  });

export const bookingNumberSchema = z
  .string({ error: 'Booking Number is required' })
  .trim()
  .min(1, 'Booking Number cannot be empty')
  .max(20, 'Booking Number must be at most 20 characters');

export const listAppointmentsSchema = z.object({
  slotDate: slotDateSchema.optional(),
  fromDate: fromDateSchema.optional(),
  doctorId: positiveIdSchema('Doctor ID').optional(),
  therapistId: positiveIdSchema('Therapist ID').optional(),
  patientId: positiveIdSchema('Patient ID').optional(),
  appointmentStatusId: positiveIdSchema('Appointment status ID').optional(),
  statusCategories: z.array(z.enum(APPOINTMENT_STATUS_CATEGORIES)).min(1).optional(),
  query: z.string().trim().optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().optional(),
});

/** At most this many Therapists can be picked for one Therapist Day Schedule download. */
const THERAPIST_DAY_SCHEDULE_MAX_THERAPISTS = 100;

// One day of the Therapist Day View; no Therapists means every Therapist, plus the Appointments
// that have none.
export const therapistDayScheduleSchema = z.object({
  slotDate: slotDateSchema,
  therapistIds: z
    .array(positiveIdSchema('Therapist ID'))
    .max(
      THERAPIST_DAY_SCHEDULE_MAX_THERAPISTS,
      `Select at most ${THERAPIST_DAY_SCHEDULE_MAX_THERAPISTS} Therapists`
    )
    .optional()
    .transform((ids) => (ids && ids.length > 0 ? [...new Set(ids)] : undefined)),
});

export type CreateAppointmentInput = z.infer<typeof createAppointmentSchema>;
export type CancelAppointmentInput = z.infer<typeof cancelAppointmentSchema>;
export type RescheduleAppointmentInput = z.infer<typeof rescheduleAppointmentSchema>;
export type SetAppointmentTreatmentInput = z.infer<typeof setAppointmentTreatmentSchema>;
export type ValidatedSetAppointmentTreatmentData = {
  id: number;
  tenantId: string;
  /**
   * The Doctor making the change, who must still be the Appointment's own when it is written;
   * absent for a Tenant Admin, who may change any Appointment.
   */
  doctorId?: number;
  /** Absent when only the Notes for Therapist change. */
  treatmentId?: number;
  bookingPath: BookingPath;
  totalSessions?: number;
  /** A Session of a current Plan of the Treatment to book instead of starting a new Plan. */
  planSession?: { planId: number; sessionId: number };
  /** Null clears the notes; absent keeps them. */
  notesForTherapist?: string | null;
};
export type UpdateAppointmentInput = z.infer<typeof updateAppointmentSchema>;
export type ValidatedUpdateAppointmentData = UpdateAppointmentInput & {
  id: number;
  tenantId: string;
  timeZone: string;
};
export type ValidatedCancelAppointmentData = CancelAppointmentInput & {
  id: number;
  tenantId: string;
};
export type ValidatedRescheduleAppointmentData = RescheduleAppointmentInput & {
  id: number;
  tenantId: string;
  timeZone: string;
};
export type BookingPath = (typeof bookingPathValues)[number];
export type ListAppointmentsInput = z.infer<typeof listAppointmentsSchema>;
export type CreateAppointmentData = CreateAppointmentInput & { tenantId: string };
export type ValidatedCreateAppointmentData = CreateAppointmentData & { timeZone: string };
export type AppointmentListParams = ListAppointmentsInput & { tenantId: string };
export type TherapistDayScheduleInput = z.infer<typeof therapistDayScheduleSchema>;
export type ProcedureResourceAvailabilityInput = z.infer<
  typeof procedureResourceAvailabilitySchema
>;
export type ProcedureResourceAvailabilityParams = ProcedureResourceAvailabilityInput & {
  tenantId: string;
};

export type AppointmentReferenceSummary = {
  id: number;
  name: string;
  code: string;
};

export type AppointmentPatientSummary = {
  id: number;
  mrn: string;
  phone: string;
  lastName: string;
  firstName: string;
  registrationStatus: PatientRegistrationStatus;
};

export type PotentialPatientMatch = AppointmentPatientSummary & {
  isActive: boolean;
};

export type Appointment = {
  id: number;
  cancelledAt: Date | null;
  remarks: string | null;
  rescheduleReason: string | null;
  /** What the Doctor or a Tenant Admin asks of the Therapist who delivers the Treatment. */
  notesForTherapist: string | null;
  rotaName: string | null;
  doctorRotaId: number | null;
  roomId?: number | null;
  tenantId: string;
  slotDate: string;
  startTime: string | null;
  endTime: string | null;
  bookingPath: BookingPath;
  bookingNumber: string;
  createdOn: Date;
  doctor: {
    id: number;
    name: string;
  } | null;
  therapist?: {
    id: number;
    name: string;
  } | null;
  patient: AppointmentPatientSummary;
  appointmentMode: AppointmentReferenceSummary | null;
  appointmentType: AppointmentReferenceSummary | null;
  appointmentReason: AppointmentReferenceSummary | null;
  appointmentCancelledReason: AppointmentReferenceSummary | null;
  appointmentStatus: AppointmentReferenceSummary & {
    category: Lowercase<AppointmentStatusCategory>;
  };
  treatment: TreatmentSummary | null;
  treatmentSession: TreatmentSessionSummary | null;
  slots: Array<{
    status: 'Booked';
    slotTime: string;
  }>;
};

export const appointmentIdSchema = z.coerce
  .number({ error: 'Appointment ID is required' })
  .int('Appointment ID must be an integer')
  .positive('Appointment ID must be positive');
