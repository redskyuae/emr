import type { CommandResult } from '@/app/api/lib/utils/types';
import { drainSourceSyncQueue, type SourceSyncDrainResult } from '../queue/drain-source-sync-queue';
import type { SourceSyncLog } from '../queue/source-sync-queue-processor';
import type { SourceSyncQueueSettings } from '../queue/source-sync-queue-settings';
import { sourceSyncRepository } from '../repository/source-sync-repository';
import { validateSourceSyncDrain } from '../validator/drain-source-sync-queue-validator';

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
  const validation = await validateSourceSyncDrain(settings, deadline);

  if (!validation.success) return validation;

  const context = validation.data;
  const run = await sourceSyncRepository.runDrainExclusively(context.tenantId, () =>
    drainSourceSyncQueue(settings, context, { deadline, log })
  );

  return {
    success: true,
    data: run.ran
      ? { ran: true, ...run.result }
      : { ran: false, reason: 'another drain is running' },
  };
}
