'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';

import { parseApiError } from '@/app/queries/api-error';
import type { UpdateTenantRequest, UpdateTenantResponse } from '@/app/api/v1/tenants/[id]/types';

type UpdateTenantVariables = {
  tenantId: string;
  request: UpdateTenantRequest;
};

async function updateTenant({
  tenantId,
  request,
}: UpdateTenantVariables): Promise<UpdateTenantResponse> {
  const response = await fetch(`/api/v1/tenants/${encodeURIComponent(tenantId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(request),
  });

  if (!response.ok) {
    throw await parseApiError(response, 'Could not update the Tenant');
  }

  return response.json() as Promise<UpdateTenantResponse>;
}

export function useUpdateTenant() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: updateTenant,
    // The Tenant Time Zone decides "today" for every list, so refetch everything, not just `/me`.
    onSuccess: () => {
      void queryClient.invalidateQueries();
    },
  });
}
