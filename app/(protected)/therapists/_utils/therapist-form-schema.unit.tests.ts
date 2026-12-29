import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { therapistFormSchema } from './therapist-form-schema';
import {
  buildCreateTherapistRequest,
  buildUpdateTherapistRequest,
  EMPTY_THERAPIST_FORM_VALUES,
} from './therapist-form-values';

const validTherapistForm = {
  name: 'Anjali Nair',
  email: 'anjali@example.com',
  password: 'password123',
  dateOfBirth: '1990-04-12',
  therapistSkillIds: [],
};

describe('therapistFormSchema', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 30, 10, 0, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should reject a date of birth in the future', () => {
    const result = therapistFormSchema.safeParse({
      ...validTherapistForm,
      dateOfBirth: '2026-10-01',
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues).toContainEqual(
      expect.objectContaining({
        path: ['dateOfBirth'],
        message: 'Date of birth cannot be in the future.',
      })
    );
  });

  it('should accept a date of birth of today', () => {
    const result = therapistFormSchema.safeParse({
      ...validTherapistForm,
      dateOfBirth: '2026-09-30',
    });

    expect(result.success).toBe(true);
  });

  it('should accept a date of birth in the past', () => {
    expect(therapistFormSchema.safeParse(validTherapistForm).success).toBe(true);
  });

  it('should accept an empty date of birth', () => {
    const result = therapistFormSchema.safeParse({ ...validTherapistForm, dateOfBirth: '' });

    expect(result.success).toBe(true);
  });

  it('should check the phone against its country and leave an unchanged saved one alone', () => {
    const errorsOf = (phone: string, savedPhone?: string) =>
      therapistFormSchema
        .safeParse({ ...validTherapistForm, phone, savedPhone })
        .error?.issues.map(({ path, message }) => ({ path, message })) ?? [];

    expect(errorsOf('')).toEqual([]);
    expect(errorsOf('+919876543210')).toEqual([]);
    expect(errorsOf('+9198765', '9876543210')).toEqual([
      { path: ['phone'], message: 'Phone must be 10 digits for India (+91).' },
    ]);
    expect(errorsOf('9876543210', '9876543210')).toEqual([]);
  });

  it('should not send the saved phone to the API', () => {
    const values = { ...EMPTY_THERAPIST_FORM_VALUES, phone: '+919876543210', savedPhone: '98765' };

    for (const request of [
      buildCreateTherapistRequest(values),
      buildUpdateTherapistRequest(values),
    ]) {
      expect(request).toMatchObject({ phone: '+919876543210' });
      expect(request).not.toHaveProperty('savedPhone');
    }
  });
});
