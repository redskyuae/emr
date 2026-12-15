import { describe, expect, it } from 'vitest';

import { therapistDayExportFormSchema } from './therapist-day-export-form-schema';

function messages(input: unknown) {
  return therapistDayExportFormSchema.safeParse(input).error?.issues.map((issue) => issue.message);
}

describe('therapistDayExportFormSchema', () => {
  it('should send no Therapist filter for every Therapist, whatever is ticked', () => {
    expect(therapistDayExportFormSchema.parse({ scope: 'all', therapistIds: [3] })).toEqual({
      therapistIds: undefined,
    });
  });

  it('should send the ticked Therapists', () => {
    expect(therapistDayExportFormSchema.parse({ scope: 'selected', therapistIds: [8, 3] })).toEqual(
      { therapistIds: [8, 3] }
    );
  });

  it('should ask for at least one Therapist when choosing Therapists', () => {
    expect(messages({ scope: 'selected', therapistIds: [] })).toEqual([
      'Select at least one Therapist.',
    ]);
  });

  it('should refuse more than 100 Therapists', () => {
    const therapistIds = Array.from({ length: 101 }, (_, index) => index + 1);

    expect(messages({ scope: 'selected', therapistIds })).toEqual([
      'Select at most 100 Therapists.',
    ]);
    expect(messages({ scope: 'selected', therapistIds: therapistIds.slice(1) })).toBeUndefined();
  });
});
