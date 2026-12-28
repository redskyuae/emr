import { StatusCodes } from 'http-status-codes';
import { describe, expect, it } from 'vitest';

import type { Treatment, TreatmentSession } from '../../treatment/schemas/treatment-schema';
import { validateTreatmentBooking } from './treatment-booking-rules';

function treatment(overrides: Partial<Treatment>) {
  return {
    sessions: [{ sessionNumber: 1 }] as TreatmentSession[],
    therapistSkillId: null,
    defaultTotalSessions: null,
    sessionStructure: 'REPEATABLE' as const,
    ...overrides,
  };
}

describe('validateTreatmentBooking', () => {
  it('should prefer the requested Sessions of a Repeatable Treatment over its default', () => {
    const repeatable = treatment({ defaultTotalSessions: 7 });

    expect(validateTreatmentBooking(repeatable, 3)).toMatchObject({ data: { totalSessions: 3 } });
    expect(validateTreatmentBooking(repeatable, undefined)).toMatchObject({
      data: { totalSessions: 7 },
    });
  });

  it('should need a Session count when a Repeatable Treatment has no default', () => {
    expect(validateTreatmentBooking(treatment({}), undefined)).toEqual({
      success: false,
      errors: ['Total Sessions is required for a Repeatable Treatment without a default.'],
    });
  });

  it('should refuse a Session count for a Sequenced Treatment', () => {
    expect(validateTreatmentBooking(treatment({ sessionStructure: 'SEQUENCED' }), 2)).toEqual({
      success: false,
      errors: ['Sequenced Treatments derive their count from Session templates.'],
    });
  });

  it.each(['SEQUENCED', 'REPEATABLE'] as const)(
    'should refuse a %s Treatment without Session templates',
    (sessionStructure) => {
      expect(
        validateTreatmentBooking(treatment({ sessionStructure, sessions: [] }), undefined)
      ).toMatchObject({ success: false, status: StatusCodes.CONFLICT });
    }
  );

  it("should take the Therapist Skill of the first Session before the Treatment's own", () => {
    const sessions = [
      { sessionNumber: 2, therapistSkillId: 22 },
      { sessionNumber: 1, therapistSkillId: 21 },
    ] as TreatmentSession[];

    expect(
      validateTreatmentBooking(
        treatment({ sessions, therapistSkillId: 9, sessionStructure: 'SEQUENCED' }),
        undefined
      )
    ).toEqual({ success: true, data: { requiredTherapistSkillId: 21 } });
  });
});
