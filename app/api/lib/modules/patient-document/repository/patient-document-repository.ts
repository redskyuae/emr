import { and, asc, eq } from 'drizzle-orm';

import { db } from '@/app/db';
import { patientDocument as patientDocumentTable } from '@/app/db/schema/patient-document';
import type {
  PatientDocument,
  PatientDocumentMetadata,
  ValidatedAddPatientDocumentData,
} from '../schemas/patient-document-schema';

type Executor = Pick<typeof db, 'insert'>;

const documentColumns = {
  id: patientDocumentTable.id,
  fileUrl: patientDocumentTable.fileUrl,
  fileName: patientDocumentTable.fileName,
  fileSize: patientDocumentTable.fileSize,
  patientId: patientDocumentTable.patientId,
  createdOn: patientDocumentTable.createdOn,
  contentType: patientDocumentTable.contentType,
};

async function listByPatient(tenantId: string, patientId: number): Promise<PatientDocument[]> {
  return db
    .select(documentColumns)
    .from(patientDocumentTable)
    .where(
      and(
        eq(patientDocumentTable.tenantId, tenantId),
        eq(patientDocumentTable.patientId, patientId),
        eq(patientDocumentTable.isDeleted, false)
      )
    )
    .orderBy(asc(patientDocumentTable.createdOn), asc(patientDocumentTable.id));
}

async function findById(id: number, tenantId: string): Promise<PatientDocument | undefined> {
  const [row] = await db
    .select(documentColumns)
    .from(patientDocumentTable)
    .where(
      and(
        eq(patientDocumentTable.id, id),
        eq(patientDocumentTable.tenantId, tenantId),
        eq(patientDocumentTable.isDeleted, false)
      )
    )
    .limit(1);

  return row;
}

/** Whether a document that is not deleted still points at the file. */
async function isFileInUse(fileUrl: string, tenantId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: patientDocumentTable.id })
    .from(patientDocumentTable)
    .where(
      and(
        eq(patientDocumentTable.fileUrl, fileUrl),
        eq(patientDocumentTable.tenantId, tenantId),
        eq(patientDocumentTable.isDeleted, false)
      )
    )
    .limit(1);

  return row !== undefined;
}

async function addDocument(data: ValidatedAddPatientDocumentData): Promise<PatientDocument> {
  const [created] = await db
    .insert(patientDocumentTable)
    .values({
      tenantId: data.tenantId,
      patientId: data.patientId,
      fileName: data.fileName,
      fileUrl: data.fileUrl,
      contentType: data.contentType,
      fileSize: data.fileSize,
    })
    .returning(documentColumns);

  return created;
}

// Used inside the registration transaction so a Patient and the documents attached at
// registration are created atomically. Accepts the transaction executor.
async function insertMany(
  executor: Executor,
  tenantId: string,
  patientId: number,
  documents: PatientDocumentMetadata[]
): Promise<void> {
  if (documents.length === 0) {
    return;
  }

  await executor.insert(patientDocumentTable).values(
    documents.map((document) => ({
      tenantId,
      patientId,
      fileName: document.fileName,
      fileUrl: document.fileUrl,
      contentType: document.contentType,
      fileSize: document.fileSize,
    }))
  );
}

async function deleteDocument(id: number, tenantId: string): Promise<PatientDocument | undefined> {
  const deletedOn = new Date();

  const [deleted] = await db
    .update(patientDocumentTable)
    .set({ isDeleted: true, modifiedOn: deletedOn, deletedOn })
    .where(
      and(
        eq(patientDocumentTable.id, id),
        eq(patientDocumentTable.tenantId, tenantId),
        eq(patientDocumentTable.isDeleted, false)
      )
    )
    .returning(documentColumns);

  return deleted;
}

export const patientDocumentRepository = {
  findById,
  insertMany,
  addDocument,
  isFileInUse,
  listByPatient,
  deleteDocument,
};
