import type { SingleQueryResult } from '@/app/api/lib/utils/types';
import { sourceSyncRepository } from '../repository/source-sync-repository';
import type { SourceSyncStatus } from '../schemas/source-sync-status-schema';
import { validateGetSourceSyncStatus } from '../validator/get-source-sync-status-validator';

/** How the Tenant's last Source Sync delivery went, or `null` when none has arrived. */
export async function getSourceSyncStatusQuery(
  tenantId: unknown
): Promise<SingleQueryResult<SourceSyncStatus | null>> {
  const validation = validateGetSourceSyncStatus(tenantId);

  if (!validation.success) return { success: false, errors: validation.errors };

  const status = await sourceSyncRepository.getStatus(validation.data);

  return { success: true, data: status ?? null };
}
