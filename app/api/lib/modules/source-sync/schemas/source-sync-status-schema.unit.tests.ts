import { describe, expect, it } from 'vitest';

import { sourceSyncTenantIdSchema } from './source-sync-status-schema';

describe('sourceSyncTenantIdSchema', () => {
  it('should trim the Tenant ID', () => {
    expect(sourceSyncTenantIdSchema.parse(' tenant-1 ')).toBe('tenant-1');
  });

  it('should reject a missing or empty Tenant ID', () => {
    expect(sourceSyncTenantIdSchema.safeParse(undefined).error?.issues[0].message).toBe(
      'Tenant ID is required'
    );
    expect(sourceSyncTenantIdSchema.safeParse('  ').error?.issues[0].message).toBe(
      'Tenant ID cannot be empty'
    );
  });
});
