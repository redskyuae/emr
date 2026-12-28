import { describe, expect, it } from 'vitest';

import { setTreatmentFormSchema } from './set-treatment-form-schema';

const values = { treatmentId: '41', totalSessions: '', notesForTherapist: '' };

describe('setTreatmentFormSchema', () => {
  it.each(['', '1', '100', ' 7 '])('should accept %j Sessions', (totalSessions) => {
    expect(setTreatmentFormSchema.safeParse({ ...values, totalSessions }).success).toBe(true);
  });

  it.each(['0', '101', '1.5', 'many'])('should reject %j Sessions', (totalSessions) => {
    expect(
      setTreatmentFormSchema.safeParse({ ...values, totalSessions }).error?.issues[0].message
    ).toBe('Number of Sessions must be between 1 and 100.');
  });

  it('should limit the Notes for Therapist', () => {
    const notes = (length: number) =>
      setTreatmentFormSchema.safeParse({ ...values, notesForTherapist: 'a'.repeat(length) });

    expect(notes(1000).success).toBe(true);
    expect(notes(1001).error?.issues[0].message).toBe(
      'Notes for Therapist must be at most 1000 characters.'
    );
  });
});
