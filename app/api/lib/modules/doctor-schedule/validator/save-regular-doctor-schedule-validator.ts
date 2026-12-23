import type { ValidationResult } from '@/app/api/lib/utils/types';
import { formatValidationErrors } from '@/app/api/lib/utils/utils';
import {
  saveRegularDoctorScheduleSchema,
  type SaveRegularDoctorScheduleInput,
} from '../schemas/doctor-schedule-schema';
import { getDayRotaErrors, getDoctorErrors, getTenantNow } from './schedule-change-checks';

export async function validateSaveRegularDoctorSchedule(
  payload: unknown,
  tenantId: string
): Promise<ValidationResult<SaveRegularDoctorScheduleInput>> {
  const result = saveRegularDoctorScheduleSchema.safeParse(payload);

  if (!result.success) {
    return { success: false, errors: formatValidationErrors(result.error) };
  }

  const now = await getTenantNow(tenantId);

  if (!now.success) {
    return now;
  }

  if (result.data.slotFromDate < now.data.date) {
    return { success: false, errors: ['Slot from date cannot be in the past.'] };
  }

  const doctorErrors = await getDoctorErrors(result.data.doctorId, tenantId);

  if (doctorErrors.length > 0) {
    return { success: false, errors: doctorErrors };
  }

  const rotaErrors = await getDayRotaErrors(
    result.data.days.map((day) => day.rotaIds),
    tenantId
  );

  return rotaErrors.length > 0
    ? { success: false, errors: rotaErrors }
    : { success: true, data: result.data };
}
