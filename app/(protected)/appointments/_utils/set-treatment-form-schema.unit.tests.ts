import { describe, expect, it } from 'vitest';

import { setTreatmentFormSchema } from './set-treatment-form-schema';

describe('setTreatmentFormSchema', () => {
  it.each(['', '1', '100', ' 7 '])('should accept %j Sessions', (totalSessions) => {
    expect(setTreatmentFormSchema.safeParse({ treatmentId: '41', totalSessions }).success).toBe(
      true
    );
  });

  it.each(['0', '101', '1.5', 'many'])('should reject %j Sessions', (totalSessions) => {
    expect(
      setTreatmentFormSchema.safeParse({ treatmentId: '41', totalSessions }).error?.issues[0]
        .message
    ).toBe('Number of Sessions must be between 1 and 100.');
  });

  it('should require a Treatment', () => {
    expect(
      setTreatmentFormSchema.safeParse({ treatmentId: '', totalSessions: '' }).error?.issues[0]
        .message
    ).toBe('Treatment is required.');
  });
});
