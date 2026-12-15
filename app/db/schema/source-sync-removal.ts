import { integer, pgTable, timestamp, uniqueIndex, varchar } from 'drizzle-orm/pg-core';

// The removal of a Source Patient or Source Visit the EMR never stored. A removed record that
// exists keeps its own source version on its soft-deleted row; one that never arrived has no
// row, so this keeps the version instead. An older upsert delivered after the removal is then
// skipped as stale rather than bringing the removed record back. It is sync state, not
// clinical data.
export const sourceSyncRemoval = pgTable(
  'source_sync_removal',
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    tenantId: varchar('tenant_id', { length: 255 }).notNull(),
    recordType: varchar('record_type', { length: 20 }).notNull(),
    sourceId: integer('source_id').notNull(),
    sourceVersion: integer('source_version').notNull(),
    sourceHash: varchar('source_hash', { length: 64 }).notNull(),
    removedOn: timestamp('removed_on', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    tenantRecordUniqueIdx: uniqueIndex('source_sync_removal_tenant_record_idx').on(
      table.tenantId,
      table.recordType,
      table.sourceId
    ),
  })
);
