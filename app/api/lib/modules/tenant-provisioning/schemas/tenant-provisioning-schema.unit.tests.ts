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
});
