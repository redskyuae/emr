import { StatusCodes } from 'http-status-codes';

import type { ValidationResult } from '@/app/api/lib/utils/types';
import { getTenantNow } from '../../doctor-schedule/validator/schedule-change-checks';
import { doctorCustomScheduleRepository } from '../repository/doctor-custom-schedule-repository';
import type { DeleteDoctorCustomScheduleData } from '../schemas/doctor-custom-schedule-schema';
import { validateGetDoctorCustomScheduleById } from './get-doctor-custom-schedule-by-id-validator';

/** Shared by update and delete: the Custom Schedule must exist and not be over. */
export async function validateDeleteDoctorCustomSchedule(
  id: unknown,
  tenantId: string
): Promise<ValidationResult<DeleteDoctorCustomScheduleData>> {
  const idResult = validateGetDoctorCustomScheduleById(id, tenantId);

  if (!idResult.success) {
    return idResult;
  }

  const existing = await doctorCustomScheduleRepository.getDoctorCustomScheduleById(
    idResult.data.id,
    idResult.data.tenantId
  );

  if (!existing) {
    return {
      success: false,
      status: StatusCodes.NOT_FOUND,
      errors: ['Doctor custom schedule not found'],
    };
  }

  const now = await getTenantNow(tenantId);

  if (!now.success) {
    return now;
  }

  if (existing.toDate < now.data.date) {
    return {
      success: false,
      status: StatusCodes.CONFLICT,
      errors: ['A Custom Schedule that is over cannot be changed.'],
    };
  }

  return { success: true, data: { ...idResult.data, today: now.data.date } };
}
