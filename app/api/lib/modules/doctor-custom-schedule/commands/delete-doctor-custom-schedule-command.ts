import { StatusCodes } from 'http-status-codes';

import type { CommandResult } from '@/app/api/lib/utils/types';
import { doctorCustomScheduleRepository } from '../repository/doctor-custom-schedule-repository';
import type { DoctorCustomSchedule } from '../schemas/doctor-custom-schedule-schema';
import { validateDeleteDoctorCustomSchedule } from '../validator/delete-doctor-custom-schedule-validator';

export async function deleteDoctorCustomScheduleCommand(
  id: unknown,
  tenantId: string
): Promise<CommandResult<DoctorCustomSchedule>> {
  const validationResult = await validateDeleteDoctorCustomSchedule(id, tenantId);

  if (!validationResult.success) {
    return validationResult;
  }

  const data = await doctorCustomScheduleRepository.deleteDoctorCustomSchedule(
    validationResult.data
  );

  return data
    ? { success: true, data }
    : {
        success: false,
        status: StatusCodes.NOT_FOUND,
        errors: ['Doctor custom schedule not found'],
      };
}
