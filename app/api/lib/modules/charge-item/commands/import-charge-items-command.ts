import { StatusCodes } from 'http-status-codes';

import { getDatabaseError } from '@/app/api/lib/utils/db-errors';
import type { CommandResult } from '@/app/api/lib/utils/types';
import { TreatmentLinkConflictError } from '../errors/treatment-link-conflict-error';
import { chargeItemRepository } from '../repository/charge-item-repository';
import type { ChargeItemImportResult } from '../schemas/charge-item-import-schema';
import { validateImportChargeItems } from '../validator/import-charge-items-validator';

// A dry run only reports on the rows. A real import creates all of them or none, so a price
// list is never left half loaded.
export async function importChargeItemsCommand(
  payload: unknown,
  tenantId: string
): Promise<CommandResult<ChargeItemImportResult>> {
  const validationResult = await validateImportChargeItems(payload, tenantId);

  if (!validationResult.success) {
    return validationResult;
  }

  const { rows, items, dryRun } = validationResult.data;

  if (dryRun) {
    return { success: true, data: { rows, dryRun, created: 0, linkedTreatments: 0 } };
  }

  const rowErrors = rows.flatMap((row) =>
    row.errors.map((error) => `Row ${row.index + 1}: ${error}`)
  );

  if (rowErrors.length > 0) {
    return { success: false, errors: rowErrors };
  }

  try {
    const imported = await chargeItemRepository.importChargeItems(tenantId, items);

    return { success: true, data: { rows, dryRun, ...imported } };
  } catch (error) {
    if (error instanceof TreatmentLinkConflictError) {
      return { success: false, errors: [error.message], status: StatusCodes.CONFLICT };
    }

    // Someone saved one of these names or codes after the rows were checked.
    if (getDatabaseError(error)?.code === '23505') {
      return {
        success: false,
        status: StatusCodes.CONFLICT,
        errors: [
          'A Charge Item with one of these names or codes was just added. Check the file again.',
        ],
      };
    }

    throw error;
  }
}
