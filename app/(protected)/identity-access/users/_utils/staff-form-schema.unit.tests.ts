import { describe, expect, it } from 'vitest';

import { staffCreateFormSchema, staffEditFormSchema } from './staff-form-schema';

const profile = { name: 'Asha Rao', staffCode: '', designation: '', gender: '', dateOfBirth: '' };

const createErrorsOf = (phone: string) =>
  staffCreateFormSchema
    .safeParse({
      ...profile,
      phone,
      email: 'asha@example.com',
      password: 'password123',
      roleIds: [1],
    })
    .error?.issues.map(({ path, message }) => ({ path, message })) ?? [];

const editErrorsOf = (phone: string, savedPhone: string) =>
  staffEditFormSchema
    .safeParse({ ...profile, phone, savedPhone })
    .error?.issues.map(({ path, message }) => ({ path, message })) ?? [];

describe('Staff form phone', () => {
  it('should accept an empty phone and a valid phone of any country', () => {
    for (const phone of ['', '+971501234567', '+919876543210']) {
      expect(createErrorsOf(phone)).toEqual([]);
      expect(editErrorsOf(phone, '')).toEqual([]);
    }
  });

  it('should reject a phone that breaks the rule of its country', () => {
    const errors = [{ path: ['phone'], message: 'Phone must be 10 digits for India (+91).' }];

    expect(createErrorsOf('+9198765')).toEqual(errors);
    expect(editErrorsOf('+9198765', '+919876543210')).toEqual(errors);
  });

  it('should leave an unchanged saved phone that predates the rules alone', () => {
    for (const saved of ['9876543210', '+91-9876543210', ' ext 204 ']) {
      expect(editErrorsOf(saved, saved)).toEqual([]);
    }
  });
});
