'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';

import type {
  AddPatientDocumentRequest,
  AddPatientDocumentResponse,
} from '@/app/api/v1/patients/[id]/documents/types';
import { parseApiError } from '@/app/queries/api-error';
import { patientDocumentsQueryKey } from './usePatientDocuments';

type AddPatientDocumentVariables = {
  patientId: number;
  request: AddPatientDocumentRequest;
};

async function addPatientDocument({
  patientId,
  request,
}: AddPatientDocumentVariables): Promise<AddPatientDocumentResponse> {
  const response = await fetch(`/api/v1/patients/${patientId}/documents`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(request),
  });

  if (!response.ok) {
    throw await parseApiError(response, 'Could not attach the document');
  }

  return response.json() as Promise<AddPatientDocumentResponse>;
}

export function useAddPatientDocument() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: addPatientDocument,
    onSuccess: (_response, { patientId }) =>
      queryClient.invalidateQueries({ queryKey: patientDocumentsQueryKey(patientId) }),
  });
}
