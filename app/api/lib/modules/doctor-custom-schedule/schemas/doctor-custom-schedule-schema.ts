import { z } from 'zod';

import { daysBetween } from '@/lib/doctor-roster';
import type { DoctorScheduleRotaDetail } from '../../doctor-schedule/schemas/doctor-schedule-schema';

const MAX_DAYS = 366;

const isValidDateOnly = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));

  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
};

const dateOnlySchema = (fieldName: string) =>
  z
    .string({ error: `${fieldName} is required` })
    .trim()
    .min(1, `${fieldName} is required`)
    .refine(isValidDateOnly, `${fieldName} must be a valid date`);

const positiveIdSchema = (fieldName: string) =>
  z.coerce
    .number({ error: `${fieldName} is required` })
    .int(`${fieldName} must be an integer`)
    .positive(`${fieldName} must be positive`);

export const doctorCustomScheduleTenantIdSchema = z
  .string({ error: 'Tenant ID is required' })
  .trim()
  .min(1, 'Tenant ID cannot be empty');

export const doctorCustomScheduleIdSchema = positiveIdSchema('Doctor custom schedule ID');

export const saveDoctorCustomScheduleSchema = z
  .object({
    type: z.enum(['HOURS', 'WEEK_OFF', 'LEAVE'], {
      error: 'Type must be one of HOURS, WEEK_OFF, or LEAVE',
    }),
    reason: z
      .string({ error: 'Reason must be text' })
      .trim()
      .max(100, 'Reason must be at most 100 characters')
      .transform((value) => value || undefined)
      .optional(),
    toDate: dateOnlySchema('To date'),
    doctorId: positiveIdSchema('Doctor ID'),
    fromDate: dateOnlySchema('From date'),
    rotaIds: z
      .array(positiveIdSchema('Doctor rota ID'), { error: 'Doctor rotas must be a list' })
      .refine((ids) => new Set(ids).size === ids.length, 'Doctor rota IDs must be unique')
      .default([]),
  })
  .strict()
  .refine((data) => data.toDate >= data.fromDate, {
    path: ['toDate'],
    message: 'To date must be on or after from date',
  })
  .refine((data) => daysBetween(data.fromDate, data.toDate) < MAX_DAYS, {
    path: ['toDate'],
    message: `A Custom Schedule can cover at most ${MAX_DAYS} days`,
  })
  .refine((data) => data.type !== 'HOURS' || data.rotaIds.length > 0, {
    path: ['rotaIds'],
    message: 'Doctor rota is required',
  })
  .refine((data) => data.type === 'HOURS' || data.rotaIds.length === 0, {
    path: ['rotaIds'],
    message: 'Doctor rotas are only allowed for different hours',
  });

export const doctorCustomScheduleListParamsSchema = z
  .object({
    page: z.coerce
      .number()
      .int('Page must be an integer')
      .positive('Page must be positive')
      .optional(),
    limit: z.coerce
      .number()
      .int('Limit must be an integer')
      .positive('Limit must be positive')
      .max(999, 'Limit must be at most 999')
      .optional(),
    toDate: dateOnlySchema('To date').optional(),
    tenantId: doctorCustomScheduleTenantIdSchema,
    doctorId: positiveIdSchema('Doctor ID').optional(),
    fromDate: dateOnlySchema('From date').optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.fromDate === undefined || data.toDate === undefined || data.toDate >= data.fromDate,
    { path: ['toDate'], message: 'To date must be on or after from date' }
  );

export type SaveDoctorCustomScheduleInput = z.infer<typeof saveDoctorCustomScheduleSchema>;
export type DoctorCustomScheduleListParams = z.infer<typeof doctorCustomScheduleListParamsSchema>;

export type CreateDoctorCustomScheduleData = SaveDoctorCustomScheduleInput & { tenantId: string };
/** `today` is the Tenant's local date: the days before it keep the schedule they had. */
export type UpdateDoctorCustomScheduleData = CreateDoctorCustomScheduleData & {
  id: number;
  today: string;
};
export type DeleteDoctorCustomScheduleData = { id: number; today: string; tenantId: string };

export type DoctorCustomSchedule = {
  id: number;
  type: SaveDoctorCustomScheduleInput['type'];
  reason: string | null;
  toDate: string;
  tenantId: string;
  doctorId: number;
  fromDate: string;
  createdOn: Date;
  modifiedOn: Date;
  rotaDetails: DoctorScheduleRotaDetail[];
};
