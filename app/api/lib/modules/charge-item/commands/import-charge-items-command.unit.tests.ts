import { StatusCodes } from 'http-status-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TreatmentLinkConflictError } from '../errors/treatment-link-conflict-error';
import { chargeItemRepository } from '../repository/charge-item-repository';
import { createChargeItemSchema } from '../schemas/charge-item-schema';
import { validateImportChargeItems } from '../validator/import-charge-items-validator';
import { importChargeItemsCommand } from './import-charge-items-command';

vi.mock('../repository/charge-item-repository', () => ({
  chargeItemRepository: { importChargeItems: vi.fn() },
}));
vi.mock('../validator/import-charge-items-validator', () => ({
  validateImportChargeItems: vi.fn(),
}));

const repo = vi.mocked(chargeItemRepository);
const validate = vi.mocked(validateImportChargeItems);
const item = createChargeItemSchema.parse({
  name: 'Abhyanga',
  code: 'ABH',
  category: 'PROCEDURE',
  unitPrice: 250,
});
const row = {
  index: 0,
  errors: [] as string[],
  name: 'Abhyanga',
  code: 'ABH',
  unitPrice: 250,
  treatmentCount: 2,
  category: 'PROCEDURE' as const,
};
const validated = { dryRun: false, rows: [row], items: [item] };

describe('importChargeItemsCommand', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    validate.mockResolvedValue({ success: true, data: validated });
    repo.importChargeItems.mockResolvedValue({ created: 1, linkedTreatments: 2 });
  });

  it('should return the validation failure without writing', async () => {
    validate.mockResolvedValue({ success: false, errors: ['Rows are required'] });

    await expect(importChargeItemsCommand({}, 'tenant-1')).resolves.toEqual({
      success: false,
      errors: ['Rows are required'],
    });
    expect(repo.importChargeItems).not.toHaveBeenCalled();
  });

  it('should only report on the rows in a dry run', async () => {
    validate.mockResolvedValue({ success: true, data: { ...validated, dryRun: true } });

    await expect(importChargeItemsCommand({}, 'tenant-1')).resolves.toEqual({
      success: true,
      data: { rows: [row], dryRun: true, created: 0, linkedTreatments: 0 },
    });
    expect(repo.importChargeItems).not.toHaveBeenCalled();
  });

  it('should import nothing when any row has an error', async () => {
    const bad = { ...row, index: 1, errors: ['Charge item code ABH already exists.'] };
    validate.mockResolvedValue({ success: true, data: { ...validated, rows: [row, bad] } });

    await expect(importChargeItemsCommand({}, 'tenant-1')).resolves.toEqual({
      success: false,
      errors: ['Row 2: Charge item code ABH already exists.'],
    });
    expect(repo.importChargeItems).not.toHaveBeenCalled();
  });

  it('should create the rows for the session tenant', async () => {
    await expect(importChargeItemsCommand({}, 'tenant-1')).resolves.toEqual({
      success: true,
      data: { rows: [row], dryRun: false, created: 1, linkedTreatments: 2 },
    });
    expect(repo.importChargeItems).toHaveBeenCalledWith('tenant-1', [item]);
  });

  it('should report a Treatment link conflict found while saving', async () => {
    const error = new TreatmentLinkConflictError('Too many Treatments');
    repo.importChargeItems.mockRejectedValueOnce(error);

    await expect(importChargeItemsCommand({}, 'tenant-1')).resolves.toEqual({
      success: false,
      status: StatusCodes.CONFLICT,
      errors: ['Too many Treatments'],
    });
  });

  it('should map a Postgres 23505 to a conflict and rethrow anything else', async () => {
    repo.importChargeItems.mockRejectedValueOnce({ cause: { code: '23505' } });
    await expect(importChargeItemsCommand({}, 'tenant-1')).resolves.toMatchObject({
      success: false,
      status: StatusCodes.CONFLICT,
    });

    const error = new Error('database down');
    repo.importChargeItems.mockRejectedValueOnce(error);
    await expect(importChargeItemsCommand({}, 'tenant-1')).rejects.toBe(error);
  });
});
