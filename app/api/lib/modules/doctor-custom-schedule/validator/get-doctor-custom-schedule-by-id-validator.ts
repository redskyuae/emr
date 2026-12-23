import type { ValidationResult } from '@/app/api/lib/utils/types';
import { formatValidationErrors } from '@/app/api/lib/utils/utils';
import {
  doctorCustomScheduleIdSchema,
  doctorCustomScheduleTenantIdSchema,
} from '../schemas/doctor-custom-schedule-schema';

export function validateGetDoctorCustomScheduleById(
  id: unknown,
  tenantId: unknown
): ValidationResult<{ id: number; tenantId: string }> {
  const idResult = doctorCustomScheduleIdSchema.safeParse(id);
  const tenantIdResult = doctorCustomScheduleTenantIdSchema.safeParse(tenantId);

  if (idResult.success && tenantIdResult.success) {
    return { success: true, data: { id: idResult.data, tenantId: tenantIdResult.data } };
  }

  return {
    success: false,
    errors: [
      ...(idResult.success ? [] : [`Doctor custom schedule ${String(id)} is Invalid.`]),
      ...(tenantIdResult.success ? [] : formatValidationErrors(tenantIdResult.error)),
    ],
  };
}
