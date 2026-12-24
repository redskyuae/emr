import type { ValidationResult } from '@/app/api/lib/utils/types';
import { formatValidationErrors } from '@/app/api/lib/utils/utils';
import { sourceSyncTenantIdSchema } from '../schemas/source-sync-status-schema';

export function validateGetSourceSyncStatus(tenantId: unknown): ValidationResult<string> {
  const result = sourceSyncTenantIdSchema.safeParse(tenantId);

  return result.success
    ? { success: true, data: result.data }
    : { success: false, errors: formatValidationErrors(result.error) };
}
