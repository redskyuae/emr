import { z } from 'zod';

export const sourceSyncTenantIdSchema = z
  .string({ error: 'Tenant ID is required' })
  .trim()
  .min(1, 'Tenant ID cannot be empty');

/** SUCCEEDED when every change in the delivery was applied, skipped or parked; FAILED otherwise. */
export type SourceSyncOutcome = 'SUCCEEDED' | 'FAILED';

/** How a Tenant's last Source Sync delivery went. */
export type SourceSyncStatus = {
  lastSyncedOn: Date;
  lastOutcome: SourceSyncOutcome;
  /** Null when no delivery has been applied in full yet. */
  lastSucceededOn: Date | null;
};
