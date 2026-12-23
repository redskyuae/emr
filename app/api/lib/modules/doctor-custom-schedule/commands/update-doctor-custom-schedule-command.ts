import { StatusCodes } from 'http-status-codes';

import type { CommandResult } from '@/app/api/lib/utils/types';
import { doctorCustomScheduleRepository } from '../repository/doctor-custom-schedule-repository';
import type { DoctorCustomSchedule } from '../schemas/doctor-custom-schedule-schema';
import { validateUpdateDoctorCustomSchedule } from '../validator/update-doctor-custom-schedule-validator';

export async function updateDoctorCustomScheduleCommand(
  id: unknown,
  payload: unknown,
  tenantId: string
): Promise<CommandResult<DoctorCustomSchedule>> {
  const validationResult = await validateUpdateDoctorCustomSchedule(id, payload, tenantId);

  if (!validationResult.success) {
    return validationResult;
  }

  const data = await doctorCustomScheduleRepository.updateDoctorCustomSchedule({
    ...validationResult.data,
    tenantId,
  });

  return data
    ? { success: true, data }
    : {
        success: false,
        status: StatusCodes.NOT_FOUND,
        errors: ['Doctor custom schedule not found'],
      };
}
