import type { VisitDocumentMetadata } from '@/app/api/lib/modules/visit-document/schemas/visit-document-schema';
import { deleteTenantDocumentBlob, uploadTenantDocument } from './tenant-document-storage';

// Sent back by clients to persist the document against a Visit (check-in payload or
// POST /visits/{id}/documents).
export type UploadedVisitDocument = VisitDocumentMetadata;

export async function uploadVisitDocument(
  tenantId: string,
  file: File
): Promise<UploadedVisitDocument> {
  return uploadTenantDocument(tenantId, 'visit-documents', file);
}

export async function deleteVisitDocumentBlob(url: string): Promise<void> {
  await deleteTenantDocumentBlob(url);
}
