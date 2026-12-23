import type { ValidationResult } from '@/app/api/lib/utils/types';
import { formatValidationErrors } from '@/app/api/lib/utils/utils';
import { chargeItemRepository } from '../repository/charge-item-repository';
import {
  importChargeItemsSchema,
  type ChargeItemImportRow,
} from '../schemas/charge-item-import-schema';
import {
  MAX_LINKED_TREATMENTS,
  createChargeItemSchema,
  type CreateChargeItemInput,
} from '../schemas/charge-item-schema';
import {
  CHARGE_ITEM_CODE_EXISTS,
  CHARGE_ITEM_NAME_EXISTS,
  duplicateError,
} from './charge-item-uniqueness-validator';

export type ValidatedChargeItemImport = {
  dryRun: boolean;
  rows: ChargeItemImportRow[];
  items: CreateChargeItemInput[];
};

// Row problems are part of the result, not a failure: the preview has to show every row.
export async function validateImportChargeItems(
  payload: unknown,
  tenantId: string
): Promise<ValidationResult<ValidatedChargeItemImport>> {
  const result = importChargeItemsSchema.safeParse(payload);

  if (!result.success) {
    return { success: false, errors: formatValidationErrors(result.error) };
  }

  const parsedRows = result.data.rows.map((row) =>
    // Links come from matching codes, never from the file.
    createChargeItemSchema.safeParse({ ...row, treatmentIds: undefined })
  );
  const items = parsedRows.flatMap((row) => (row.success ? [row.data] : []));
  const procedureCodes = items
    .filter((item) => item.category === 'PROCEDURE')
    .map((item) => item.code);

  const [taken, treatmentCounts] = await Promise.all([
    chargeItemRepository.findTakenNamesAndCodes(
      tenantId,
      items.map((item) => item.name),
      items.map((item) => item.code)
    ),
    chargeItemRepository.countUnpricedTreatmentsByCode(tenantId, procedureCodes),
  ]);
  const takenNames = new Set(taken.map((item) => item.name.toLowerCase()));
  const takenCodes = new Set(taken.map((item) => item.code.toLowerCase()));
  const namesInFile = new Set<string>();
  const codesInFile = new Set<string>();
  const validItems: CreateChargeItemInput[] = [];

  const rows = parsedRows.map((row, index): ChargeItemImportRow => {
    if (!row.success) {
      const submitted = result.data.rows[index];

      return {
        index,
        errors: formatValidationErrors(row.error),
        name: typeof submitted.name === 'string' ? submitted.name : null,
        code: typeof submitted.code === 'string' ? submitted.code : null,
        unitPrice: null,
        category: null,
        treatmentCount: 0,
      };
    }

    const { name, code, category, unitPrice } = row.data;
    const nameKey = name.toLowerCase();
    const codeKey = code.toLowerCase();
    const treatmentCount = category === 'PROCEDURE' ? (treatmentCounts.get(codeKey) ?? 0) : 0;
    const errors: string[] = [];

    if (takenNames.has(nameKey)) errors.push(duplicateError(CHARGE_ITEM_NAME_EXISTS, name));
    if (takenCodes.has(codeKey)) errors.push(duplicateError(CHARGE_ITEM_CODE_EXISTS, code));
    if (namesInFile.has(nameKey)) {
      errors.push(`Charge item name ${name} is used by an earlier row.`);
    }
    if (codesInFile.has(codeKey)) {
      errors.push(`Charge item code ${code} is used by an earlier row.`);
    }

    if (treatmentCount > MAX_LINKED_TREATMENTS) {
      errors.push(
        `Charge item code ${code} matches ${treatmentCount} Treatments. A Charge Item can price at most ${MAX_LINKED_TREATMENTS}.`
      );
    }

    // Only a row that will be created reserves its name and code, so a rejected
    // row does not also reject the good row after it.
    if (errors.length === 0) {
      namesInFile.add(nameKey);
      codesInFile.add(codeKey);
      validItems.push(row.data);
    }

    return {
      index,
      errors,
      name,
      code,
      category,
      unitPrice,
      treatmentCount,
    };
  });

  return { success: true, data: { rows, items: validItems, dryRun: result.data.dryRun } };
}
