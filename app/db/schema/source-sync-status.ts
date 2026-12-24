import { sql } from 'drizzle-orm';
import { check, integer, pgTable, timestamp, uniqueIndex, varchar } from 'drizzle-orm/pg-core';

// How the last Source Sync delivery of a Tenant went: one row per Tenant, overwritten by every
// delivery that carries changes. It is sync state, not a history; the logs keep each delivery.
export const sourceSyncStatus = pgTable(
  'source_sync_status',
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    tenantId: varchar('tenant_id', { length: 255 }).notNull(),
    lastOutcome: varchar('last_outcome', { length: 20, enum: ['SUCCEEDED', 'FAILED'] }).notNull(),
    lastSyncedOn: timestamp('last_synced_on', { withTimezone: true }).notNull(),
    // Null until a delivery is applied in full.
    lastSucceededOn: timestamp('last_succeeded_on', { withTimezone: true }),
  },
  (table) => ({
    tenantUniqueIdx: uniqueIndex('source_sync_status_tenant_idx').on(table.tenantId),
    lastOutcomeCheck: check(
      'source_sync_status_last_outcome_check',
      sql`${table.lastOutcome} in ('SUCCEEDED', 'FAILED')`
    ),
  })
);
