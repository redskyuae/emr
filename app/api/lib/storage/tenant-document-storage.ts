import { del, put } from '@vercel/blob';

import type { VisitDocumentMetadata } from '@/app/api/lib/modules/visit-document/schemas/visit-document-schema';

export type TenantDocumentFolder = 'visit-documents' | 'patient-documents';

// Blob is addressed by pathname; scoping by tenant keeps one Tenant's files from
// ever colliding with another's, and the random suffix avoids clobbering when two
// uploads share a filename.
function documentPathname(tenantId: string, folder: TenantDocumentFolder, fileName: string) {
  const safeName = fileName.replace(/[^\w.\-]+/g, '_').slice(0, 200) || 'document';
  return `tenants/${tenantId}/${folder}/${safeName}`;
}

// The result is exactly the metadata a client sends back to persist the document, so
// callers can pass it straight through without reshaping.
export async function uploadTenantDocument(
  tenantId: string,
  folder: TenantDocumentFolder,
  file: File
): Promise<VisitDocumentMetadata> {
  const contentType = file.type || 'application/octet-stream';

  const blob = await put(documentPathname(tenantId, folder, file.name), file, {
    access: 'public',
    contentType,
    addRandomSuffix: true,
  });

  return {
    fileName: file.name,
    fileUrl: blob.url,
    contentType,
    fileSize: file.size,
  };
}

// Best-effort: the document row is soft-deleted regardless, so a failure to remove the
// underlying blob must not fail the delete. The orphaned blob can be swept later.
export async function deleteTenantDocumentBlob(url: string): Promise<void> {
  try {
    await del(url);
  } catch {
    // Swallow — the DB row is the source of truth for what a record shows.
  }
}
