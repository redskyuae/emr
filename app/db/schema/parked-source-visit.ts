import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  jsonb,
  pgTable,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core';

// A Source Visit that arrived before its Patient. Visit Sync holds the message here and applies
// it once Patient Sync brings the Patient in. It is transient sync state, not clinical data:
// a row is removed outright once its Visit is applied.
export const parkedSourceVisit = pgTable(
  'parked_source_visit',
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    tenantId: varchar('tenant_id', { length: 255 }).notNull(),
    sourceId: integer('source_id').notNull(),
    sourceVersion: integer('source_version').notNull(),
    sourceHash: varchar('source_hash', { length: 64 }).notNull(),
    patientSourceId: integer('patient_source_id').notNull(),
    mrn: varchar({ length: 20 }),
    message: jsonb().notNull(),
    parkedOn: timestamp('parked_on', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    tenantSourceUniqueIdx: uniqueIndex('parked_source_visit_tenant_source_idx').on(
      table.tenantId,
      table.sourceId
    ),
    tenantPatientIdx: index('parked_source_visit_tenant_patient_idx').on(
      table.tenantId,
      table.patientSourceId
    ),
    tenantMrnIdx: index('parked_source_visit_tenant_mrn_idx').on(
      table.tenantId,
      sql`lower(${table.mrn})`
    ),
  })
);
