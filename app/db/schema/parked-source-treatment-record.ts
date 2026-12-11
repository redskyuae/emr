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

// A Source treatment or treatment session that arrived before what it belongs to: a treatment
// before its Patient, a session before its treatment. Treatment Sync holds the message here and
// applies it once that record arrives. It is transient sync state, not clinical data: a row is
// removed outright once its record is applied.
export const parkedSourceTreatmentRecord = pgTable(
  'parked_source_treatment_record',
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    tenantId: varchar('tenant_id', { length: 255 }).notNull(),
    // 'treatment' or 'treatment-session'.
    recordType: varchar('record_type', { length: 20 }).notNull(),
    sourceId: integer('source_id').notNull(),
    sourceVersion: integer('source_version').notNull(),
    sourceHash: varchar('source_hash', { length: 64 }).notNull(),
    // What it waits for: 'patient' (a treatment) or 'treatment' (a session), by source id.
    waitsFor: varchar('waits_for', { length: 20 }).notNull(),
    waitsForSourceId: integer('waits_for_source_id').notNull(),
    // A treatment waiting for its Patient also matches a Patient with this MRN.
    mrn: varchar({ length: 20 }),
    message: jsonb().notNull(),
    parkedOn: timestamp('parked_on', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    tenantRecordUniqueIdx: uniqueIndex('parked_source_treatment_record_tenant_record_idx').on(
      table.tenantId,
      table.recordType,
      table.sourceId
    ),
    tenantWaitsForIdx: index('parked_source_treatment_record_tenant_waits_for_idx').on(
      table.tenantId,
      table.waitsFor,
      table.waitsForSourceId
    ),
    tenantMrnIdx: index('parked_source_treatment_record_tenant_mrn_idx').on(
      table.tenantId,
      sql`lower(${table.mrn})`
    ),
  })
);
