import { z } from 'zod';

import {
  visitDocumentMetadataSchema,
  type VisitDocumentMetadata,
} from '../../visit-document/schemas/visit-document-schema';
import {
  treatmentIdSchema,
  treatmentSessionIdSchema,
  type TreatmentSessionSummary,
  type TreatmentSummary,
} from '../../treatment/schemas/treatment-schema';

export const VISIT_STATUSES = ['CHECKED_IN', 'IN_CONSULTATION', 'COMPLETED', 'CANCELLED'] as const;

// A Visit may be checked in with documents already attached (referrals, prior
// reports). Uploads happen first; only their Blob metadata rides the payload.
export const MAX_CHECK_IN_DOCUMENTS = 20;

export type VisitStatus = (typeof VISIT_STATUSES)[number];

const tenantIdSchema = z
  .string({ error: 'Tenant ID is required' })
  .trim()
  .min(1, 'Tenant ID cannot be empty');

const positiveIdSchema = (fieldName: string) =>
  z.coerce
    .number({ error: `${fieldName} is required` })
    .int(`${fieldName} must be an integer`)
    .positive(`${fieldName} must be positive`);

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

export function formatVisitDate(isoDate: string) {
  const [year, month, day] = isoDate.split('-');
  return `${day}-${month}-${year}`;
}

const visitDateSchema = z
  .string({ error: 'Visit date is required' })
  .trim()
  .min(1, 'Visit date is required')
  .transform((value, context) => {
    const isoDate = toIsoDate(value);

    if (!isoDate) {
      context.addIssue({ code: 'custom', message: 'Visit date must be in DD-MM-YYYY format' });
      return z.NEVER;
    }

    return isoDate;
  });

export const visitIdSchema = positiveIdSchema('Visit ID');
export const visitTenantIdSchema = tenantIdSchema;

const chiefComplaintSchema = z
  .string()
  .trim()
  .max(500, 'Chief complaint must be at most 500 characters')
  .optional()
  .nullable()
  .transform((value) => (value === null || value === '' ? undefined : value));

const remarksSchema = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((value) => (value === null || value === '' ? undefined : value));

// Check-in has two shapes: fulfil an Appointment, or a Walk-in that names the
// Patient (and optionally the Doctor) directly. Supplying appointmentId together
// with patientId is ambiguous about which Patient the Visit belongs to, so it is
// rejected. A Doctorless Appointment may send doctorId with appointmentId.
// Whether a Doctor is required depends on the Visit Type, so the validator
// enforces it once the Visit Type is resolved.
export const checkInVisitSchema = z
  .object({
    appointmentId: positiveIdSchema('Appointment ID').optional(),
    patientId: positiveIdSchema('Patient ID').optional(),
    doctorId: positiveIdSchema('Doctor ID').optional(),
    visitTypeId: positiveIdSchema('Visit type ID'),
    admitSourceId: positiveIdSchema('Admit source ID').optional(),
    chiefComplaint: chiefComplaintSchema,
    remarks: remarksSchema,
    documents: z
      .array(visitDocumentMetadataSchema)
      .max(MAX_CHECK_IN_DOCUMENTS, `At most ${MAX_CHECK_IN_DOCUMENTS} documents can be attached`)
      .optional(),
  })
  .superRefine((data, context) => {
    const hasAppointment = data.appointmentId !== undefined;
    const hasWalkIn = data.patientId !== undefined;

    if (hasAppointment && hasWalkIn) {
      context.addIssue({
        code: 'custom',
        message:
          'Provide either appointmentId for an Appointment check-in or patientId for a Walk-in Visit, not both.',
      });
      return;
    }

    if (!hasAppointment && data.patientId === undefined) {
      context.addIssue({ code: 'custom', message: 'Patient ID is required for a Walk-in Visit' });
    }
  });

const optionalClearableId = (schema: typeof treatmentIdSchema) =>
  z.union([schema, z.null()]).optional();

export const updateVisitSchema = z
  .object({
    chiefComplaint: chiefComplaintSchema,
    remarks: remarksSchema,
    treatmentId: optionalClearableId(treatmentIdSchema),
    treatmentSessionId: optionalClearableId(treatmentSessionIdSchema),
  })
  .superRefine((data, context) => {
    const hasTreatment = data.treatmentId !== undefined;
    const hasSession = data.treatmentSessionId !== undefined;

    if (
      hasTreatment !== hasSession ||
      (data.treatmentId === null) !== (data.treatmentSessionId === null)
    ) {
      context.addIssue({
        code: 'custom',
        path: hasTreatment ? ['treatmentSessionId'] : ['treatmentId'],
        message: 'Treatment and Session must be provided together.',
      });
    }
  });

// Amending a Completed Visit is a full replace: the client always sends the
// whole form, so an absent optional field means "cleared", not "unchanged".
export const amendVisitSchema = z
  .object({
    remarks: remarksSchema,
    doctorId: z.union([positiveIdSchema('Doctor ID'), z.null()]).optional(),
    visitTypeId: positiveIdSchema('Visit type ID'),
    chiefComplaint: chiefComplaintSchema,
    treatmentId: optionalClearableId(treatmentIdSchema),
    admitSourceId: z.union([positiveIdSchema('Admit source ID'), z.null()]).optional(),
    treatmentSessionId: optionalClearableId(treatmentSessionIdSchema),
  })
  .superRefine((data, context) => {
    const hasTreatment = data.treatmentId != null;
    const hasSession = data.treatmentSessionId != null;

    if (hasTreatment !== hasSession) {
      context.addIssue({
        code: 'custom',
        path: hasTreatment ? ['treatmentSessionId'] : ['treatmentId'],
        message: 'Treatment and Session must be provided together.',
      });
    }
  })
  .transform((data) => ({
    remarks: data.remarks,
    doctorId: data.doctorId ?? null,
    visitTypeId: data.visitTypeId,
    treatmentId: data.treatmentId ?? null,
    admitSourceId: data.admitSourceId ?? null,
    chiefComplaint: data.chiefComplaint,
    treatmentSessionId: data.treatmentSessionId ?? null,
  }));

export const cancelVisitSchema = z.object({
  cancellationReason: z
    .string({ error: 'Cancellation reason is required' })
    .trim()
    .min(1, 'Cancellation reason cannot be empty')
    .max(255, 'Cancellation reason must be at most 255 characters'),
});

// Range bounds for searching past Visits; inclusive on both ends.
const dateFilterSchema = (fieldName: string) =>
  z.string().transform((value, context) => {
    const isoDate = toIsoDate(value.trim());

    if (!isoDate) {
      context.addIssue({ code: 'custom', message: `${fieldName} must be in DD-MM-YYYY format` });
      return z.NEVER;
    }

    return isoDate;
  });

export const listVisitsSchema = z
  .object({
    visitDate: visitDateSchema.optional(),
    toDate: dateFilterSchema('To date').optional(),
    fromDate: dateFilterSchema('From date').optional(),
    doctorId: positiveIdSchema('Doctor ID').optional(),
    patientId: positiveIdSchema('Patient ID').optional(),
    visitTypeId: positiveIdSchema('Visit Type ID').optional(),
    status: z.enum(VISIT_STATUSES, { error: 'Status is Invalid.' }).optional(),
    query: z.string().trim().max(100, 'Search must be at most 100 characters').optional(),
    page: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().positive().optional(),
  })
  .refine((filters) => !filters.fromDate || !filters.toDate || filters.fromDate <= filters.toDate, {
    message: 'From date must be on or before To date',
    path: ['toDate'],
  });

// The Visits board tiles count one day's queue, optionally for one Doctor.
export const visitStatusCountsSchema = z.object({
  visitDate: visitDateSchema,
  doctorId: positiveIdSchema('Doctor ID').optional(),
});

export type CheckInVisitInput = z.infer<typeof checkInVisitSchema>;
export type UpdateVisitInput = z.infer<typeof updateVisitSchema>;
export type AmendVisitInput = z.infer<typeof amendVisitSchema>;
export type CancelVisitInput = z.infer<typeof cancelVisitSchema>;
export type ListVisitsInput = z.infer<typeof listVisitsSchema>;

export type ValidatedCheckInVisitData = {
  tenantId: string;
  patientId: number;
  doctorId: number | null;
  visitTypeId: number;
  admitSourceId?: number;
  appointmentId?: number;
  treatmentId?: number;
  treatmentSessionId?: number;
  chiefComplaint?: string;
  remarks?: string;
  visitDate: string;
  documents?: VisitDocumentMetadata[];
};

export type VisitListParams = ListVisitsInput & { tenantId: string };

export type VisitStatusCountsParams = z.infer<typeof visitStatusCountsSchema> & {
  tenantId: string;
};

export type VisitStatusCounts = Record<VisitStatus, number>;

export type VisitPatientSummary = {
  id: number;
  mrn: string;
  phone: string;
  lastName: string;
  firstName: string;
  /** True for a Legacy Patient; false for a Patient registered in the EMR. */
  isLegacy: boolean;
};

export type VisitDoctorSummary = {
  id: number;
  name: string;
};

export type VisitTypeSummary = {
  id: number;
  name: string;
  code: string;
};

type VisitAdmitSourceSummary = {
  id: number;
  name: string;
  code: string;
};

export type VisitAppointmentSummary = {
  id: number;
  bookingNumber: string;
};

export type Visit = {
  id: number;
  tenantId: string;
  visitNumber: string;
  status: VisitStatus;
  visitDate: string;
  queueToken: number;
  chiefComplaint: string | null;
  remarks: string | null;
  legacyVisitNumber: string | null;
  checkedInAt: Date;
  consultationStartedAt: Date | null;
  completedAt: Date | null;
  cancelledAt: Date | null;
  cancellationReason: string | null;
  /**
   * When the latest Clinical Note the Visit's Doctor wrote on this Visit was signed; null while
   * none is signed. An In Consultation Visit with a value reads as Doctor Signed.
   */
  doctorSignedAt: Date | null;
  createdOn: Date;
  modifiedOn: Date;
  patient: VisitPatientSummary;
  /** Null when the Visit was created without a Doctor (any Visit Type but OPD Consultation). */
  doctor: VisitDoctorSummary | null;
  visitType: VisitTypeSummary;
  admitSource: VisitAdmitSourceSummary | null;
  appointment: VisitAppointmentSummary | null;
  treatment: TreatmentSummary | null;
  treatmentSession: TreatmentSessionSummary | null;
};
