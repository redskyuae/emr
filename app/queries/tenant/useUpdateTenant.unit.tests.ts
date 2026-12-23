import { describe, expect, it } from 'vitest';

import type { MeResponse } from '@/app/api/v1/me/types';

import { withSavedTenant } from './useUpdateTenant';

const currentUser = {
  data: {
    permissions: ['visit:read'],
    tenant: {
      id: 'org-1',
      name: 'Al Noor Hospitals',
      slug: 'al-noor-hospitals',
      isActive: true,
      timeZone: 'Asia/Kolkata',
    },
  },
} as MeResponse;

const savedTenant = {
  id: 'org-1',
  name: 'Al Noor Hospitals',
  slug: 'al-noor-hospitals',
  logo: null,
  isActive: true,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  timeZone: 'Asia/Dubai',
  isOnboarded: true,
};

describe('withSavedTenant', () => {
  it("should put the saved time zone on the Current User's Tenant", () => {
    expect(withSavedTenant(currentUser, savedTenant)).toEqual({
      data: {
        permissions: ['visit:read'],
        tenant: { ...currentUser.data.tenant, timeZone: 'Asia/Dubai' },
      },
    });
  });

  it('should leave the Current User alone when another Tenant was saved', () => {
    expect(withSavedTenant(currentUser, { ...savedTenant, id: 'org-2' })).toBe(currentUser);
  });

  it('should leave an empty cache empty', () => {
    expect(withSavedTenant(undefined, savedTenant)).toBeUndefined();
  });
});
