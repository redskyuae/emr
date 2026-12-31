'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';

import { parseApiError } from '@/app/queries/api-error';
import type {
  ImportChargeItemsRequest,
  ImportChargeItemsResponse,
} from '@/app/api/v1/charge-items/import/types';
import { CHARGE_ITEMS_KEY } from './useChargeItems';

async function importChargeItems(
  request: ImportChargeItemsRequest
): Promise<ImportChargeItemsResponse> {
  const response = await fetch('/api/v1/charge-items/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(request),
  });

  if (!response.ok) {
    throw await parseApiError(response, 'Could not import Charge Items');
  }

  return response.json() as Promise<ImportChargeItemsResponse>;
}

export function useImportChargeItems() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: importChargeItems,
    // Also after a failure, because a lost response can hide an import that was saved.
    onSettled: async (_result, error, request) => {
      // A dry run changes nothing.
      if (request.dryRun) return;
      const refreshed = queryClient.invalidateQueries({ queryKey: CHARGE_ITEMS_KEY });
      // A failure is shown at once, not after the list has retried on the same bad connection.
      if (!error) await refreshed;
    },
  });
}
