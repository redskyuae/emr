import { describe, expect, it } from 'vitest';

import { signupSchema } from './tenant-provisioning-schema';

const validSignup = {
  password: 'StrongerPass123',
  ownerName: 'Dr. Aisha Rahman',
  tenantName: 'Al Noor Hospitals',
  ownerEmail: 'aisha@alnoor.example',
};

function errorMessages(payload: unknown) {
  const result = signupSchema.safeParse(payload);

  return result.success ? [] : result.error.issues.map((issue) => issue.message);
}

describe('signupSchema', () => {
  it('should accept a signup without a time zone', () => {
    const result = signupSchema.safeParse(validSignup);

    expect(result.success).toBe(true);
    expect(result.success && result.data.timeZone).toBeUndefined();
  });

  it('should accept and trim an IANA time zone', () => {
    const result = signupSchema.safeParse({ ...validSignup, timeZone: '  Asia/Dubai  ' });

    expect(result.success && result.data.timeZone).toBe('Asia/Dubai');
  });

  it('should reject a time zone that is not an IANA time zone', () => {
    expect(errorMessages({ ...validSignup, timeZone: 'Gulf Standard Time' })).toEqual([
      'Tenant time zone must be a valid IANA time zone',
    ]);
  });

  it('should reject an empty time zone', () => {
    expect(errorMessages({ ...validSignup, timeZone: '   ' })).toContain(
      'Tenant time zone cannot be empty'
    );
  });

  it('should reject fields the signup contract does not define', () => {
    expect(signupSchema.safeParse({ ...validSignup, tenantId: 'org-1' }).success).toBe(false);
  });

  it.each([
    ['tenantName', 'Tenant name is required'],
    ['ownerName', 'Owner name is required'],
    ['ownerEmail', 'Owner email is required'],
    ['password', 'Password is required'],
  ])('should require %s', (field, message) => {
    const payload: Record<string, unknown> = { ...validSignup };
    delete payload[field];

    expect(errorMessages(payload)).toEqual([message]);
  });

  it('should trim names and lowercase the owner email', () => {
    const result = signupSchema.safeParse({
      ...validSignup,
      tenantName: '  Al Noor Hospitals  ',
      ownerName: '  Dr. Aisha Rahman  ',
      ownerEmail: '  Aisha@AlNoor.Example  ',
    });

    expect(result.success && result.data).toMatchObject({
      tenantName: 'Al Noor Hospitals',
      ownerName: 'Dr. Aisha Rahman',
      ownerEmail: 'aisha@alnoor.example',
    });
  });

  it('should reject names that are blank or longer than 100 characters', () => {
    expect(errorMessages({ ...validSignup, tenantName: '   ' })).toEqual([
      'Tenant name cannot be empty',
    ]);
    expect(errorMessages({ ...validSignup, ownerName: '   ' })).toEqual([
      'Owner name cannot be empty',
    ]);
    expect(errorMessages({ ...validSignup, tenantName: 'a'.repeat(101) })).toEqual([
      'Tenant name must be at most 100 characters',
    ]);
    expect(errorMessages({ ...validSignup, ownerName: 'a'.repeat(101) })).toEqual([
      'Owner name must be at most 100 characters',
    ]);
    expect(signupSchema.safeParse({ ...validSignup, tenantName: 'a'.repeat(100) }).success).toBe(
      true
    );
  });

  it('should reject an invalid owner email', () => {
    expect(errorMessages({ ...validSignup, ownerEmail: 'not-an-email' })).toEqual([
      'Owner email must be valid',
    ]);
  });

  it('should keep the password between 8 and 128 characters', () => {
    expect(errorMessages({ ...validSignup, password: 'a'.repeat(7) })).toEqual([
      'Password must be at least 8 characters',
    ]);
    expect(errorMessages({ ...validSignup, password: 'a'.repeat(129) })).toEqual([
      'Password must be at most 128 characters',
    ]);
    expect(signupSchema.safeParse({ ...validSignup, password: 'a'.repeat(8) }).success).toBe(true);
    expect(signupSchema.safeParse({ ...validSignup, password: 'a'.repeat(128) }).success).toBe(
      true
    );
  });
});
