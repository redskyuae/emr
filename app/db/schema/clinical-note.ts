import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core';

import { admission as admissionTable } from './admission';
import { clinicalNoteType as clinicalNoteTypeTable } from './clinical-note-type';
import { masterColumns } from './helpers';
import { patient as patientTable } from './patient';
import { visit as visitTable } from './visit';

const { id, isDeleted, createdOn, modifiedOn, deletedOn } = masterColumns();

export const clinicalNote = pgTable(
  'clinical_note',
  {
    id,
    tenantId: varchar('tenant_id', { length: 255 }).notNull(),
    patientId: integer('patient_id')
      .notNull()
      .references(() => patientTable.id),
    // Nullable: Clinical Notes may be authored during a Visit, an Admission, or standalone.
    visitId: integer('visit_id').references(() => visitTable.id),
    admissionId: integer('admission_id').references(() => admissionTable.id),
    noteTypeId: integer('note_type_id')
      .notNull()
      .references(() => clinicalNoteTypeTable.id),
    subjective: text(),
    objective: text(),
    assessment: text(),
    plan: text(),
    status: varchar({ length: 20 }).notNull().default('draft'),
    signedAt: timestamp('signed_at', { withTimezone: true }),
    authorUserId: varchar('author_user_id', { length: 255 }).notNull(),
    recordedByUserId: varchar('recorded_by_user_id', { length: 255 }).notNull(),
    // Set by `visit:amend` on a Completed Visit; null when the note was never amended.
    amendedAt: timestamp('amended_at', { withTimezone: true }),
    amendedByUserId: varchar('amended_by_user_id', { length: 255 }),
    // The Source System's identity for the Consultation note received through Consultation Sync;
    // null for notes written here. Like a Source Visit, its version and hash only grow forward.
    sourceId: integer('source_id'),
    sourceVersion: integer('source_version'),
    sourceHash: varchar('source_hash', { length: 64 }),
    // The Source Consultation that owns this note when it is one of its Progress Notes; such notes
    // are replaced as a set each time the consultation syncs. Null for every other note.
    sourceConsultationId: integer('source_consultation_id'),
    isDeleted,
    createdOn,
    modifiedOn,
    deletedOn,
  },
  (table) => ({
    singleClinicalParentCheck: check(
      'clinical_note_single_parent_check',
      sql`not (${table.visitId} is not null and ${table.admissionId} is not null)`
    ),
    tenantPatientIdx: index('clinical_note_tenant_patient_idx').on(table.tenantId, table.patientId),
    // Every Visit read looks up the Visit's signed notes (Doctor Signed), so it must not scan
    // all of the Tenant's notes.
    tenantVisitIdx: index('clinical_note_tenant_visit_idx').on(table.tenantId, table.visitId),
    // A Source Consultation maps to one Consultation note for its whole history: the index
    // includes soft-deleted rows, so a removed consultation that comes back is restored.
    tenantSourceUniqueIdx: uniqueIndex('clinical_note_tenant_source_idx')
      .on(table.tenantId, table.sourceId)
      .where(sql`${table.sourceId} is not null`),
    tenantSourceConsultationIdx: index('clinical_note_tenant_source_consultation_idx').on(
      table.tenantId,
      table.sourceConsultationId
    ),
  })
);
