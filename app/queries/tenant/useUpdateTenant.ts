'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';

import { parseApiError } from '@/app/queries/api-error';
import { currentUserQueryKey } from '@/app/queries/identity-access/useCurrentUser';
import type { MeResponse } from '@/app/api/v1/me/types';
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

/** The cached Current User with the saved Tenant's details, when it is that Tenant. */
export function withSavedTenant(
  current: MeResponse | undefined,
  tenant: UpdateTenantResponse['data']
): MeResponse | undefined {
  if (current?.data.tenant.id !== tenant.id) {
    return current;
  }

  return {
    ...current,
    data: {
      ...current.data,
      tenant: {
        ...current.data.tenant,
        name: tenant.name,
        slug: tenant.slug,
        isActive: tenant.isActive,
        timeZone: tenant.timeZone,
      },
    },
  };
}

export function useUpdateTenant() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: updateTenant,
    onSuccess: ({ data: tenant }) => {
      // Publish the saved Tenant straight away, so the new time zone holds even if `/me` fails to refetch.
      queryClient.setQueryData<MeResponse>(currentUserQueryKey, (current) =>
        withSavedTenant(current, tenant)
      );
      // The Tenant Time Zone decides "today" for every list, so refetch everything, not just `/me`.
      void queryClient.invalidateQueries();
    },
  });
}
