import type { CommandResult } from '@/app/api/lib/utils/types';
import { doctorCustomScheduleRepository } from '../repository/doctor-custom-schedule-repository';
import type { DoctorCustomSchedule } from '../schemas/doctor-custom-schedule-schema';
import { validateCreateDoctorCustomSchedule } from '../validator/create-doctor-custom-schedule-validator';

export async function createDoctorCustomScheduleCommand(
  payload: unknown,
  tenantId: string
): Promise<CommandResult<DoctorCustomSchedule>> {
  const validationResult = await validateCreateDoctorCustomSchedule(payload, tenantId);

  if (!validationResult.success) {
    return validationResult;
  }

  const data = await doctorCustomScheduleRepository.createDoctorCustomSchedule({
    ...validationResult.data,
    tenantId,
  });

  return { success: true, data };
}
