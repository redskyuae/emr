import { StatusCodes } from 'http-status-codes';

import type { CommandResult } from '@/app/api/lib/utils/types';
import { tenantRepository } from '../../tenant/repository/tenant-repository';
import { drainSourceSyncQueue, type SourceSyncDrainResult } from '../queue/drain-source-sync-queue';
import type { SourceSyncLog } from '../queue/source-sync-queue-processor';
import type { SourceSyncQueueSettings } from '../queue/source-sync-queue-settings';
import { sourceSyncRepository } from '../repository/source-sync-repository';

/** What one scheduled drain did: nothing when another drain was already running. */
export type SourceSyncDrainOutcome =
  ({ ran: true } & SourceSyncDrainResult) | { ran: false; reason: 'another drain is running' };

/**
 * Applies what is waiting in the Source Sync queue to the configured Tenant, until the queue is
 * empty or `deadline` passes. Only one drain runs at a time; an overlapping one does nothing.
 */
export async function drainSourceSyncQueueCommand(
  settings: SourceSyncQueueSettings,
  { deadline, log }: { deadline: number; log: SourceSyncLog }
): Promise<CommandResult<SourceSyncDrainOutcome>> {
  const tenant = await tenantRepository.getTenantById(settings.tenantId);

  if (!tenant) {
    return {
      success: false,
      errors: [`Tenant ${settings.tenantId} was not found.`],
      status: StatusCodes.SERVICE_UNAVAILABLE,
    };
  }

  const context = { tenantId: tenant.id, timeZone: tenant.timeZone };
  const run = await sourceSyncRepository.runDrainExclusively(tenant.id, () =>
    drainSourceSyncQueue(settings, context, { deadline, log })
  );

  return {
    success: true,
    data: run.ran
      ? { ran: true, ...run.result }
      : { ran: false, reason: 'another drain is running' },
  };
}
