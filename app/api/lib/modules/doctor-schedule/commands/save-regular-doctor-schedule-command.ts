import type { CommandResult } from '@/app/api/lib/utils/types';
import { doctorScheduleRepository } from '../repository/doctor-schedule-repository';
import type { DoctorSchedule } from '../schemas/doctor-schedule-schema';
import { validateSaveRegularDoctorSchedule } from '../validator/save-regular-doctor-schedule-validator';

export async function saveRegularDoctorScheduleCommand(
  payload: unknown,
  tenantId: string
): Promise<CommandResult<DoctorSchedule>> {
  const validationResult = await validateSaveRegularDoctorSchedule(payload, tenantId);

  if (!validationResult.success) {
    return validationResult;
  }

  const data = await doctorScheduleRepository.saveRegularDoctorSchedule({
    ...validationResult.data,
    tenantId,
  });

  return { success: true, data };
}
