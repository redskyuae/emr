import { describe, expect, it } from 'vitest';

import { validateGetSourceSyncStatus } from './get-source-sync-status-validator';

describe('validateGetSourceSyncStatus', () => {
  it('should return the Tenant ID', () => {
    expect(validateGetSourceSyncStatus('tenant-1')).toEqual({ success: true, data: 'tenant-1' });
  });

  it('should refuse a missing Tenant ID', () => {
    expect(validateGetSourceSyncStatus(undefined)).toEqual({
      success: false,
      errors: [expect.stringContaining('Tenant ID is required')],
    });
  });
});
