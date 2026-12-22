'use client';

import { useIsMutating, useMutation } from '@tanstack/react-query';

import { parseApiError } from '@/app/queries/api-error';
import type { UploadVisitDocumentResponse } from '@/app/api/v1/visits/documents/types';

const uploadVisitDocumentKey = ['visits', 'documents', 'upload'] as const;

// Uploads one file to Blob and returns its metadata. Persisting the document
// against a Visit is a separate step (check-in payload or useAddVisitDocument),
// so this mutation touches no query cache.
async function uploadVisitDocument(file: File): Promise<UploadVisitDocumentResponse> {
  const body = new FormData();
  body.append('file', file);

  const response = await fetch('/api/v1/visits/documents', {
    method: 'POST',
    credentials: 'same-origin',
    body,
  });

  if (!response.ok) {
    throw await parseApiError(response, 'Could not upload the document');
  }

  return response.json() as Promise<UploadVisitDocumentResponse>;
}

export function useUploadVisitDocument() {
  return useMutation({ mutationKey: uploadVisitDocumentKey, mutationFn: uploadVisitDocument });
}

/** Whether a Visit document is still uploading, so a Visit is not created without it. */
export function useIsUploadingVisitDocument() {
  return useIsMutating({ mutationKey: uploadVisitDocumentKey }) > 0;
}
