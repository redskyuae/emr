import type { ListQueryResult } from '@/app/api/lib/utils/types';
import { doctorCustomScheduleRepository } from '../repository/doctor-custom-schedule-repository';
import type { DoctorCustomSchedule } from '../schemas/doctor-custom-schedule-schema';
import { validateGetDoctorCustomSchedules } from '../validator/get-doctor-custom-schedules-validator';

export async function getDoctorCustomSchedulesQuery(
  params: unknown
): Promise<ListQueryResult<DoctorCustomSchedule>> {
  const validationResult = validateGetDoctorCustomSchedules(params);

  if (!validationResult.success) {
    return validationResult;
  }

  const { data, total } = await doctorCustomScheduleRepository.getDoctorCustomSchedules(
    validationResult.data
  );

  return { success: true, data, total };
}
