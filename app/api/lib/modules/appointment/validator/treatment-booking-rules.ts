import { StatusCodes } from 'http-status-codes';

import type { ValidationResult } from '@/app/api/lib/utils/types';
import type { Treatment } from '../../treatment/schemas/treatment-schema';

export type TreatmentBookingRules = {
  /** Set for a Repeatable Treatment only; a Sequenced one has a Session per template. */
  totalSessions?: number;
  /** The Therapist Skill its first Session needs, if any. */
  requiredTherapistSkillId: number | null;
};

/** Checks a Treatment can start a new Patient Treatment Plan with this many Sessions. */
export function validateTreatmentBooking(
  treatment: Pick<
    Treatment,
    'sessions' | 'sessionStructure' | 'therapistSkillId' | 'defaultTotalSessions'
  >,
  requestedSessions: number | undefined
): ValidationResult<TreatmentBookingRules> {
  const [firstSession] = treatment.sessions.toSorted(
    (left, right) => left.sessionNumber - right.sessionNumber
  );
  const requiredTherapistSkillId =
    firstSession?.therapistSkillId ?? treatment.therapistSkillId ?? null;

  if (treatment.sessionStructure === 'REPEATABLE') {
    if (treatment.sessions.length !== 1) {
      return {
        success: false,
        errors: ['Repeatable Treatment must have exactly one Session template.'],
        status: StatusCodes.CONFLICT,
      };
    }

    const totalSessions = requestedSessions ?? treatment.defaultTotalSessions ?? undefined;

    if (totalSessions === undefined) {
      return {
        success: false,
        errors: ['Total Sessions is required for a Repeatable Treatment without a default.'],
      };
    }

    return { success: true, data: { totalSessions, requiredTherapistSkillId } };
  }

  if (requestedSessions !== undefined) {
    return {
      success: false,
      errors: ['Sequenced Treatments derive their count from Session templates.'],
    };
  }

  if (treatment.sessions.length === 0) {
    return {
      success: false,
      errors: ['Sequenced Treatment must have at least one Session template.'],
      status: StatusCodes.CONFLICT,
    };
  }

  return { success: true, data: { requiredTherapistSkillId } };
}
