import { z } from 'zod';

import type { ChargeItemCategory } from './charge-item-schema';

export const MAX_CHARGE_ITEM_IMPORT_ROWS = 2000;

// Only the envelope is checked here. Each row is checked on its own against
// createChargeItemSchema, so one bad row is reported beside its row number.
export const importChargeItemsSchema = z.object({
  dryRun: z.boolean({ error: 'dryRun must be true or false' }).optional().default(false),
  rows: z
    .array(z.record(z.string(), z.unknown()), { error: 'Rows are required' })
    .min(1, 'At least one row is required')
    .max(
      MAX_CHARGE_ITEM_IMPORT_ROWS,
      `At most ${MAX_CHARGE_ITEM_IMPORT_ROWS} rows can be imported at once`
    ),
});

// One submitted row, in order. A row with errors would not be created.
export type ChargeItemImportRow = {
  index: number;
  errors: string[];
  name: string | null;
  code: string | null;
  unitPrice: number | null;
  treatmentCount: number;
  category: ChargeItemCategory | null;
};

export type ChargeItemImportResult = {
  dryRun: boolean;
  created: number;
  linkedTreatments: number;
  rows: ChargeItemImportRow[];
};
