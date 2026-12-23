import type { PatientDocumentMetadata } from '@/app/api/lib/modules/patient-document/schemas/patient-document-schema';
import { deleteTenantDocumentBlob, uploadTenantDocument } from './tenant-document-storage';

// Sent back by clients to persist the document against a Patient (registration payload
// or POST /patients/{id}/documents).
export type UploadedPatientDocument = PatientDocumentMetadata;

export async function uploadPatientDocument(
  tenantId: string,
  file: File
): Promise<UploadedPatientDocument> {
  return uploadTenantDocument(tenantId, 'patient-documents', file);
}

export async function deletePatientDocumentBlob(url: string): Promise<void> {
  await deleteTenantDocumentBlob(url);
}
