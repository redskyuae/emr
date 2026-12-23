import type { ValidationResult } from '@/app/api/lib/utils/types';
import { formatValidationErrors } from '@/app/api/lib/utils/utils';
import {
  doctorCustomScheduleListParamsSchema,
  type DoctorCustomScheduleListParams,
} from '../schemas/doctor-custom-schedule-schema';

export function validateGetDoctorCustomSchedules(
  params: unknown
): ValidationResult<DoctorCustomScheduleListParams> {
  const result = doctorCustomScheduleListParamsSchema.safeParse(params);

  return result.success
    ? { success: true, data: result.data }
    : { success: false, errors: formatValidationErrors(result.error) };
}
