import { useQuery } from '@tanstack/react-query';

import type { GetActiveVisitResponse } from '@/app/api/v1/visits/active/types';
import { parseApiError } from '@/app/queries/api-error';

const activeVisitQueryKey = (patientId: number | null) => ['visits', 'active', patientId] as const;

async function fetchActiveVisit(patientId: number): Promise<GetActiveVisitResponse> {
  const response = await fetch(`/api/v1/visits/active?patientId=${patientId}`, {
    credentials: 'same-origin',
  });
  if (!response.ok) throw await parseApiError(response, 'Could not check for an Active Visit');
  return response.json() as Promise<GetActiveVisitResponse>;
}

/** The selected Patient's Active Visit, which stops another Visit being created for them. */
export function useActiveVisitQuery(patientId: number | null) {
  return useQuery({
    queryKey: activeVisitQueryKey(patientId),
    queryFn: () => fetchActiveVisit(patientId as number),
    enabled: patientId !== null,
    select: (response) => response.data,
    staleTime: 0,
    // Confirming the Patient waits for this answer, and check-in enforces the rule anyway.
    retry: false,
  });
}
