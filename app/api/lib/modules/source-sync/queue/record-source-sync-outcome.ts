import { describeError } from '@/app/api/lib/utils/db-errors';
import { sourceSyncRepository } from '../repository/source-sync-repository';
import type { Settlement, SourceSyncLog } from './source-sync-queue-processor';

/**
 * Records how a delivery went as the Tenant's last sync status. A status that cannot be written
 * is only logged: it must never change how the delivery itself is settled.
 */
export async function recordSourceSyncOutcome(
  tenantId: string,
  settlement: Settlement,
  log: SourceSyncLog
): Promise<void> {
  try {
    const outcome = settlement === 'ack' ? 'SUCCEEDED' : 'FAILED';
    await sourceSyncRepository.recordStatus(tenantId, outcome, new Date());
  } catch (error) {
    log({ level: 'error', event: 'status', error: describeError(error) });
  }
}
