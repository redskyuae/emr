'use client';

import { useIsMutating, useMutation } from '@tanstack/react-query';

import type { UploadPatientDocumentResponse } from '@/app/api/v1/patients/documents/types';
import { parseApiError } from '@/app/queries/api-error';

const uploadPatientDocumentKey = ['patients', 'documents', 'upload'] as const;

// Uploads one file to Blob and returns its metadata. Persisting the document against a
// Patient is a separate step (registration payload or useAddPatientDocument).
async function uploadPatientDocument(file: File): Promise<UploadPatientDocumentResponse> {
  const body = new FormData();
  body.append('file', file);

  const response = await fetch('/api/v1/patients/documents', {
    method: 'POST',
    credentials: 'same-origin',
    body,
  });

  if (!response.ok) {
    throw await parseApiError(response, 'Could not upload the document');
  }

  return response.json() as Promise<UploadPatientDocumentResponse>;
}

export function useUploadPatientDocument() {
  return useMutation({ mutationKey: uploadPatientDocumentKey, mutationFn: uploadPatientDocument });
}

/** Whether a Patient document is still uploading, so a form is not saved without it. */
export function useIsUploadingPatientDocument() {
  return useIsMutating({ mutationKey: uploadPatientDocumentKey }) > 0;
}
