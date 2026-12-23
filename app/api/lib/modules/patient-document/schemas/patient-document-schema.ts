import { z } from 'zod';

import {
  visitDocumentMetadataSchema,
  type VisitDocumentMetadata,
} from '../../visit-document/schemas/visit-document-schema';

// A Patient may be registered with documents already attached. Uploads happen first; only
// their Blob metadata rides the payload.
export const MAX_REGISTRATION_DOCUMENTS = 20;

// Patient and Visit documents are the same kind of file with the same limits, so the
// metadata a client sends back after an upload has one definition.
export const patientDocumentMetadataSchema = visitDocumentMetadataSchema;

export const patientDocumentIdSchema = z.coerce
  .number({ error: 'Document ID is required' })
  .int('Document ID must be an integer')
  .positive('Document ID must be positive');

const BLOB_HOST_SUFFIX = '.public.blob.vercel-storage.com';

/**
 * Whether the URL is one our upload endpoint handed out to this Tenant. The URL is opened in the
 * preview and passed to Blob on delete, so an external or another Tenant's URL is refused.
 */
export function isPatientDocumentUrl(fileUrl: string, tenantId: string): boolean {
  if (!URL.canParse(fileUrl)) {
    return false;
  }

  const url = new URL(fileUrl);

  return (
    url.protocol === 'https:' &&
    url.hostname.endsWith(BLOB_HOST_SUFFIX) &&
    url.pathname.startsWith(`/tenants/${encodeURIComponent(tenantId)}/patient-documents/`)
  );
}

export function patientDocumentUrlError(fileName: string) {
  return `Document ${fileName} was not uploaded for this Tenant.`;
}

export type PatientDocumentMetadata = VisitDocumentMetadata;

export type ValidatedAddPatientDocumentData = PatientDocumentMetadata & {
  tenantId: string;
  patientId: number;
};

export type ListPatientDocumentsParams = {
  tenantId: string;
  patientId: number;
};

export type DeletePatientDocumentParams = {
  tenantId: string;
  patientId: number;
  documentId: number;
};

export type PatientDocument = {
  id: number;
  patientId: number;
  fileName: string;
  fileUrl: string;
  fileSize: number;
  contentType: string;
  createdOn: Date;
};
