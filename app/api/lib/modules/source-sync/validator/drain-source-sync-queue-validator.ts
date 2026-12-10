import { StatusCodes } from 'http-status-codes';

import type { ValidationResult } from '@/app/api/lib/utils/types';
import { tenantRepository } from '../../tenant/repository/tenant-repository';
import type { SourceSyncContext } from '../schemas/source-sync-schema';
import type { SourceSyncQueueSettings } from '../queue/source-sync-queue-settings';

function unavailable(error: string): ValidationResult<never> {
  return { success: false, errors: [error], status: StatusCodes.SERVICE_UNAVAILABLE };
}

/**
 * Checks a scheduled drain can run: it has time left and its queue and Tenant are configured,
 * and the Tenant exists. Resolves the Tenant's time zone, which Visit times are read in.
 */
export async function validateSourceSyncDrain(
  settings: Pick<SourceSyncQueueSettings, 'queueName' | 'tenantId'>,
  deadline: number
): Promise<ValidationResult<SourceSyncContext>> {
  if (!settings.queueName.trim()) return unavailable('ABLY_SYNC_QUEUE is required');
  if (!settings.tenantId.trim()) return unavailable('SOURCE_SYNC_TENANT_ID is required');

  if (!Number.isFinite(deadline) || deadline <= Date.now()) {
    return {
      success: false,
      errors: ['The drain deadline must be in the future.'],
      status: StatusCodes.BAD_REQUEST,
    };
  }

  const tenant = await tenantRepository.getTenantById(settings.tenantId);

  if (!tenant) return unavailable(`Tenant ${settings.tenantId} was not found.`);

  return { success: true, data: { tenantId: tenant.id, timeZone: tenant.timeZone } };
}
