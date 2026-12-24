import { beforeEach, describe, expect, it, vi } from 'vitest';

import { chargeItemRepository } from '../repository/charge-item-repository';
import { validateImportChargeItems } from './import-charge-items-validator';

vi.mock('../repository/charge-item-repository', () => ({
  chargeItemRepository: {
    findTakenNamesAndCodes: vi.fn(),
    countUnpricedTreatmentsByCode: vi.fn(),
  },
}));

const repo = vi.mocked(chargeItemRepository);
const abhyanga = { name: 'Abhyanga', code: 'abh', category: 'PROCEDURE', unitPrice: 250 };
const consult = { name: 'Consultation', code: 'CONS', category: 'CONSULTATION', unitPrice: 200 };

async function rowsOf(rows: unknown[]) {
  const result = await validateImportChargeItems({ rows, dryRun: true }, 'tenant-1');
  if (!result.success) throw new Error(result.errors.join());
  return result.data;
}

describe('validateImportChargeItems', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    repo.findTakenNamesAndCodes.mockResolvedValue([]);
    repo.countUnpricedTreatmentsByCode.mockResolvedValue(new Map());
  });

  it('should not call the repository when the request itself is invalid', async () => {
    await expect(validateImportChargeItems({ rows: [] }, 'tenant-1')).resolves.toEqual({
      success: false,
      errors: ['At least one row is required'],
    });
    expect(repo.findTakenNamesAndCodes).not.toHaveBeenCalled();
  });

  it('should report each invalid row beside the valid ones', async () => {
    const { rows, items } = await rowsOf([{ ...abhyanga, unitPrice: 'free' }, consult]);

    expect(rows[0]).toMatchObject({ index: 0, name: 'Abhyanga', code: 'abh', unitPrice: null });
    expect(rows[0].errors).toHaveLength(1);
    expect(rows[1]).toMatchObject({ index: 1, errors: [], unitPrice: 200 });
    expect(items.map((item) => item.code)).toEqual(['CONS']);
  });

  it('should report names and codes the tenant already uses, ignoring case', async () => {
    repo.findTakenNamesAndCodes.mockResolvedValue([{ name: 'ABHYANGA', code: 'CONS' }]);

    const { rows, items } = await rowsOf([abhyanga, consult]);

    expect(rows.map((row) => row.errors)).toEqual([
      ['Charge item name Abhyanga already exists.'],
      ['Charge item code CONS already exists.'],
    ]);
    expect(items).toEqual([]);
  });

  it('should report a repeated name or code within the file on the later row', async () => {
    const { rows } = await rowsOf([
      abhyanga,
      { ...abhyanga, name: 'abhyanga', code: 'ABH2' },
      { ...abhyanga, name: 'Swedana' },
    ]);

    expect(rows.map((row) => row.errors)).toEqual([
      [],
      ['Charge item name abhyanga is used by an earlier row.'],
      ['Charge item code ABH is used by an earlier row.'],
    ]);
  });

  it('should not let a rejected row block a later good one', async () => {
    repo.findTakenNamesAndCodes.mockResolvedValue([{ name: 'Taken', code: 'OLD' }]);

    const { rows } = await rowsOf([{ ...abhyanga, name: 'Taken' }, abhyanga]);

    expect(rows[1].errors).toEqual([]);
  });

  it('should count the Treatments a Procedure would price, and never those of other items', async () => {
    repo.countUnpricedTreatmentsByCode.mockResolvedValue(
      new Map([
        ['abh', 3],
        ['cons', 1],
      ])
    );

    const { rows } = await rowsOf([abhyanga, consult]);

    expect(repo.countUnpricedTreatmentsByCode).toHaveBeenCalledWith('tenant-1', ['ABH']);
    expect(rows.map((row) => row.treatmentCount)).toEqual([3, 0]);
  });

  it('should reject a row whose code matches more Treatments than an edit accepts', async () => {
    repo.countUnpricedTreatmentsByCode.mockResolvedValue(new Map([['abh', 2001]]));

    const { rows, items } = await rowsOf([abhyanga]);

    expect(rows[0].errors).toEqual([
      'Charge item code ABH matches 2001 Treatments. A Charge Item can price at most 2000.',
    ]);
    expect(items).toEqual([]);
  });

  it('should ignore Treatment links sent in a row', async () => {
    const { items } = await rowsOf([{ ...abhyanga, treatmentIds: [1] }]);

    expect(items[0].treatmentIds).toBeUndefined();
  });
});
