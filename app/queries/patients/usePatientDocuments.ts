import { useQuery } from '@tanstack/react-query';

import type { ListPatientDocumentsResponse } from '@/app/api/v1/patients/[id]/documents/types';
import { parseApiError } from '@/app/queries/api-error';

export const patientDocumentsQueryKey = (patientId: number) =>
  ['patients', 'documents', patientId] as const;

async function fetchPatientDocuments(patientId: number): Promise<ListPatientDocumentsResponse> {
  const response = await fetch(`/api/v1/patients/${patientId}/documents`, {
    credentials: 'same-origin',
  });

  if (!response.ok) {
    throw await parseApiError(response, 'Could not load Patient documents');
  }

  return response.json() as Promise<ListPatientDocumentsResponse>;
}

function transformPatientDocumentsResponse(response: ListPatientDocumentsResponse) {
  return response.data;
}

export function usePatientDocumentsQuery(patientId: number) {
  return useQuery({
    queryKey: patientDocumentsQueryKey(patientId),
    queryFn: () => fetchPatientDocuments(patientId),
    select: transformPatientDocumentsResponse,
  });
}
