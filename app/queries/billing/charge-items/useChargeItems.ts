import { useQuery, useSuspenseQuery } from '@tanstack/react-query';

import { parseApiError } from '@/app/queries/api-error';
import type { ListChargeItemsResponse } from '@/app/api/v1/charge-items/types';

export type ChargeItemsParams = {
  query?: string;
  page?: number;
  limit?: number;
  category?: string;
  isActive?: boolean;
  /** Only the items Check-in offers without a search. */
  forVisit?: boolean;
  /** Only the item that prices this Treatment. */
  treatmentId?: number;
};

type ChargeItemsQueryOptions = {
  enabled?: boolean;
};

export const CHARGE_ITEMS_KEY = ['charge-items'] as const;

export const chargeItemsQueryKey = (params: ChargeItemsParams) =>
  [...CHARGE_ITEMS_KEY, 'list', params] as const;

async function fetchChargeItems(params: ChargeItemsParams): Promise<ListChargeItemsResponse> {
  const searchParams = new URLSearchParams();

  if (params.page) searchParams.set('page', String(params.page));
  if (params.limit) searchParams.set('limit', String(params.limit));
  if (params.query) searchParams.set('query', params.query);
  if (params.category) searchParams.set('category', params.category);
  if (params.forVisit) searchParams.set('forVisit', 'true');
  if (params.treatmentId) searchParams.set('treatmentId', String(params.treatmentId));
  if (params.isActive !== undefined) searchParams.set('isActive', String(params.isActive));

  const response = await fetch(`/api/v1/charge-items?${searchParams.toString()}`, {
    credentials: 'same-origin',
  });

  if (!response.ok) {
    throw await parseApiError(response, 'Could not load Charge Items');
  }

  return response.json() as Promise<ListChargeItemsResponse>;
}

// Non-suspense: the masters screen's category/active filters drive this query, and
// switching a filter must not blow away the surrounding toolbar and chrome.
export function useChargeItemsQuery(
  params: ChargeItemsParams,
  { enabled = true }: ChargeItemsQueryOptions = {}
) {
  return useQuery({
    enabled,
    queryKey: chargeItemsQueryKey(params),
    queryFn: () => fetchChargeItems(params),
  });
}

export function useChargeItems(params: ChargeItemsParams) {
  return useSuspenseQuery({
    queryKey: chargeItemsQueryKey(params),
    queryFn: () => fetchChargeItems(params),
  });
}
