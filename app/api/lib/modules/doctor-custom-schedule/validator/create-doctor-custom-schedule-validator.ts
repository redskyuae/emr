import type { ValidationResult } from '@/app/api/lib/utils/types';
import { formatValidationErrors } from '@/app/api/lib/utils/utils';
import {
  getDayRotaErrors,
  getDoctorErrors,
  getTenantNow,
} from '../../doctor-schedule/validator/schedule-change-checks';
import {
  saveDoctorCustomScheduleSchema,
  type SaveDoctorCustomScheduleInput,
} from '../schemas/doctor-custom-schedule-schema';

export async function validateCreateDoctorCustomSchedule(
  payload: unknown,
  tenantId: string
): Promise<ValidationResult<SaveDoctorCustomScheduleInput & { today: string }>> {
  const result = saveDoctorCustomScheduleSchema.safeParse(payload);

  if (!result.success) {
    return { success: false, errors: formatValidationErrors(result.error) };
  }

  const now = await getTenantNow(tenantId);

  if (!now.success) {
    return now;
  }

  if (result.data.fromDate < now.data.date) {
    return { success: false, errors: ['From date cannot be in the past.'] };
  }

  const doctorErrors = await getDoctorErrors(result.data.doctorId, tenantId);

  if (doctorErrors.length > 0) {
    return { success: false, errors: doctorErrors };
  }

  const rotaErrors = await getDayRotaErrors([result.data.rotaIds], tenantId);

  return rotaErrors.length > 0
    ? { success: false, errors: rotaErrors }
    : { success: true, data: { ...result.data, today: now.data.date } };
}
