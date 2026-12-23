import { StatusCodes } from 'http-status-codes';

import type { SingleQueryResult } from '@/app/api/lib/utils/types';
import { doctorCustomScheduleRepository } from '../repository/doctor-custom-schedule-repository';
import type { DoctorCustomSchedule } from '../schemas/doctor-custom-schedule-schema';
import { validateGetDoctorCustomScheduleById } from '../validator/get-doctor-custom-schedule-by-id-validator';

export async function getDoctorCustomScheduleByIdQuery(
  id: unknown,
  tenantId: string
): Promise<SingleQueryResult<DoctorCustomSchedule>> {
  const validationResult = validateGetDoctorCustomScheduleById(id, tenantId);

  if (!validationResult.success) {
    return validationResult;
  }

  const data = await doctorCustomScheduleRepository.getDoctorCustomScheduleById(
    validationResult.data.id,
    validationResult.data.tenantId
  );

  return data
    ? { success: true, data }
    : {
        success: false,
        status: StatusCodes.NOT_FOUND,
        errors: ['Doctor custom schedule not found'],
      };
}
