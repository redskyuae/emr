import type { ValidationResult } from '@/app/api/lib/utils/types';
import { formatValidationErrors } from '@/app/api/lib/utils/utils';
import { therapistRepository } from '../../therapist/repository/therapist-repository';
import {
  appointmentTenantIdSchema,
  therapistDayScheduleSchema,
} from '../schemas/appointment-schema';

export type ValidatedTherapistDaySchedule = {
  /** ISO date, `YYYY-MM-DD`. */
  slotDate: string;
  tenantId: string;
  /** The Therapists picked, in the order asked for; undefined for every Therapist. */
  therapists?: Array<{ id: number; name: string }>;
};

export async function validateGetTherapistDaySchedule(
  input: unknown,
  tenantId: unknown
): Promise<ValidationResult<ValidatedTherapistDaySchedule>> {
  const tenantIdResult = appointmentTenantIdSchema.safeParse(tenantId);
  const inputResult = therapistDayScheduleSchema.safeParse(input ?? {});

  if (!tenantIdResult.success || !inputResult.success) {
    return {
      success: false,
      errors: [
        ...(tenantIdResult.success ? [] : formatValidationErrors(tenantIdResult.error)),
        ...(inputResult.success ? [] : formatValidationErrors(inputResult.error)),
      ],
    };
  }

  const validTenantId = tenantIdResult.data;
  const { slotDate, therapistIds } = inputResult.data;

  if (!therapistIds) {
    return { success: true, data: { slotDate, tenantId: validTenantId } };
  }

  const found = await Promise.all(
    therapistIds.map((id) => therapistRepository.getTherapistById(id, validTenantId))
  );
  const errors = therapistIds.flatMap((id, index) =>
    found[index] ? [] : [`Therapist ${id} is Invalid.`]
  );

  if (errors.length > 0) {
    return { success: false, errors };
  }

  return {
    success: true,
    data: {
      slotDate,
      tenantId: validTenantId,
      therapists: found.flatMap((therapist) =>
        therapist ? [{ id: therapist.id, name: therapist.name }] : []
      ),
    },
  };
}
