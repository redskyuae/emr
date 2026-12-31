import { describe, expect, it } from 'vitest';

import { importChargeItemsSchema, MAX_CHARGE_ITEM_IMPORT_ROWS } from './charge-item-import-schema';

const errorsOf = (payload: unknown) =>
  importChargeItemsSchema.safeParse(payload).error?.issues.map((issue) => issue.message) ?? [];

describe('ChargeItem import schema', () => {
  it('should require rows', () => {
    expect(errorsOf({})).toEqual(['Rows are required']);
    expect(errorsOf({ rows: [] })).toEqual(['At least one row is required']);
  });

  it('should limit how many rows one import may hold', () => {
    const rows = Array.from({ length: MAX_CHARGE_ITEM_IMPORT_ROWS + 1 }, () => ({}));

    expect(errorsOf({ rows })).toEqual(['At most 2000 rows can be imported at once']);
    expect(errorsOf({ rows: rows.slice(1) })).toEqual([]);
  });

  it('should save by default and accept a dry run', () => {
    expect(importChargeItemsSchema.parse({ rows: [{}] }).dryRun).toBe(false);
    expect(importChargeItemsSchema.parse({ rows: [{}], dryRun: true }).dryRun).toBe(true);
    expect(errorsOf({ rows: [{}], dryRun: 'yes' })).toEqual(['dryRun must be true or false']);
  });

  it('should leave the content of each row unchecked', () => {
    expect(importChargeItemsSchema.parse({ rows: [{ unitPrice: 'free' }] }).rows).toEqual([
      { unitPrice: 'free' },
    ]);
  });
});
