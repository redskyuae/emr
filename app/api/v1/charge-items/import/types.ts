import type { ChargeItemImportResult } from '@/app/api/lib/modules/charge-item/schemas/charge-item-import-schema';
import type { SaveChargeItemRequest } from '../types';

// Rows may hold anything a file held; each one is reported on instead of failing the request.
export type ImportChargeItemsRequest = {
  dryRun?: boolean;
  rows: Array<Partial<Record<keyof Omit<SaveChargeItemRequest, 'treatmentIds'>, unknown>>>;
};

export type ImportChargeItemsResponse = {
  data: ChargeItemImportResult;
};
