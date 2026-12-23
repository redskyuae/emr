import type { ValidationResult } from '@/app/api/lib/utils/types';
import { formatValidationErrors } from '@/app/api/lib/utils/utils';
import {
  doctorScheduleAppointmentsParamsSchema,
  type DoctorScheduleAppointmentsParams,
} from '../schemas/doctor-schedule-schema';
import { getTenantNow } from './schedule-change-checks';

type DoctorScheduleAppointmentsInput = DoctorScheduleAppointmentsParams & {
  now: { date: string; time: string };
  fromDate: string;
};

export async function validateGetDoctorScheduleAppointments(
  params: unknown
): Promise<ValidationResult<DoctorScheduleAppointmentsInput>> {
  const result = doctorScheduleAppointmentsParamsSchema.safeParse(params);

  if (!result.success) {
    return { success: false, errors: formatValidationErrors(result.error) };
  }

  const now = await getTenantNow(result.data.tenantId);

  if (!now.success) {
    return now;
  }

  // Past Appointments can no longer be moved, so the period never starts before today.
  const { fromDate } = result.data;

  return {
    success: true,
    data: {
      ...result.data,
      now: now.data,
      fromDate: fromDate !== undefined && fromDate > now.data.date ? fromDate : now.data.date,
    },
  };
}
