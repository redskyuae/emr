import {
  index,
  integer,
  jsonb,
  pgTable,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core';

// A Source Consultation that arrived before its Visit. Consultation Sync holds the message here
// and applies it once Visit Sync brings the Visit in. It is transient sync state, not clinical
// data: a row is removed outright once its consultation is applied.
export const parkedSourceConsultation = pgTable(
  'parked_source_consultation',
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    tenantId: varchar('tenant_id', { length: 255 }).notNull(),
    sourceId: integer('source_id').notNull(),
    sourceVersion: integer('source_version').notNull(),
    sourceHash: varchar('source_hash', { length: 64 }).notNull(),
    visitSourceId: integer('visit_source_id').notNull(),
    message: jsonb().notNull(),
    parkedOn: timestamp('parked_on', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    tenantSourceUniqueIdx: uniqueIndex('parked_source_consultation_tenant_source_idx').on(
      table.tenantId,
      table.sourceId
    ),
    tenantVisitIdx: index('parked_source_consultation_tenant_visit_idx').on(
      table.tenantId,
      table.visitSourceId
    ),
  })
);
