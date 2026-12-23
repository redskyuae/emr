import type { ValidationResult } from '@/app/api/lib/utils/types';
import type { SaveDoctorCustomScheduleInput } from '../schemas/doctor-custom-schedule-schema';
import { validateCreateDoctorCustomSchedule } from './create-doctor-custom-schedule-validator';
import { validateDeleteDoctorCustomSchedule } from './delete-doctor-custom-schedule-validator';

export async function validateUpdateDoctorCustomSchedule(
  id: unknown,
  payload: unknown,
  tenantId: string
): Promise<ValidationResult<SaveDoctorCustomScheduleInput & { id: number; today: string }>> {
  const payloadResult = await validateCreateDoctorCustomSchedule(payload, tenantId);

  if (!payloadResult.success) {
    return payloadResult;
  }

  const existingResult = await validateDeleteDoctorCustomSchedule(id, tenantId);

  return existingResult.success
    ? { success: true, data: { ...payloadResult.data, id: existingResult.data.id } }
    : existingResult;
}
