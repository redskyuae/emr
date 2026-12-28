import { StatusCodes } from 'http-status-codes';

import type { ValidationResult } from '@/app/api/lib/utils/types';
import {
  settleAppointmentsSchema,
  type SettleAppointmentsInput,
} from '../schemas/settle-appointments-schema';

export function validateSettleAppointments(
  input: unknown
): ValidationResult<SettleAppointmentsInput> {
  const result = settleAppointmentsSchema.safeParse(input);

  if (!result.success) {
    return {
      success: false,
      errors: result.error.issues.map(({ message }) => message),
      status: StatusCodes.BAD_REQUEST,
    };
  }

  return { success: true, data: result.data };
}
