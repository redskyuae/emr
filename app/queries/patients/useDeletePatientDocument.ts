'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';

import { parseApiError } from '@/app/queries/api-error';
import { patientDocumentsQueryKey } from './usePatientDocuments';

type DeletePatientDocumentVariables = {
  patientId: number;
  documentId: number;
};

async function deletePatientDocument({
  patientId,
  documentId,
}: DeletePatientDocumentVariables): Promise<void> {
  const response = await fetch(`/api/v1/patients/${patientId}/documents/${documentId}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  });

  if (!response.ok) {
    throw await parseApiError(response, 'Could not remove the document');
  }
}

export function useDeletePatientDocument() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: deletePatientDocument,
    onSuccess: (_response, { patientId }) =>
      queryClient.invalidateQueries({ queryKey: patientDocumentsQueryKey(patientId) }),
  });
}
