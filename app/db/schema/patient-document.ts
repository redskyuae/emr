import { index, integer, pgTable, text, varchar } from 'drizzle-orm/pg-core';

import { masterColumns } from './helpers';
import { patient as patientTable } from './patient';

const { id, isDeleted, createdOn, modifiedOn, deletedOn } = masterColumns();

// Files kept with a Patient rather than with one Visit (ID scans, insurance cards, prior
// reports). The file itself lives in Vercel Blob; only its URL and metadata are persisted
// here. Distinct from patient_identity_document, which records details and holds no file.
export const patientDocument = pgTable(
  'patient_document',
  {
    id,
    tenantId: varchar('tenant_id', { length: 255 }).notNull(),
    patientId: integer('patient_id')
      .notNull()
      .references(() => patientTable.id),
    fileName: varchar('file_name', { length: 255 }).notNull(),
    fileUrl: text('file_url').notNull(),
    contentType: varchar('content_type', { length: 150 }).notNull(),
    fileSize: integer('file_size').notNull(),
    isDeleted,
    createdOn,
    modifiedOn,
    deletedOn,
  },
  (table) => ({
    tenantPatientIdx: index('patient_document_tenant_patient_idx').on(
      table.tenantId,
      table.patientId
    ),
  })
);
