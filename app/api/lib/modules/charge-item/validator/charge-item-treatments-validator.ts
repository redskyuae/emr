import { StatusCodes } from 'http-status-codes';

import type { ValidationResult } from '@/app/api/lib/utils/types';
import { chargeItemRepository } from '../repository/charge-item-repository';

type ChargeItemTreatmentsInput = {
  tenantId: string;
  treatmentIds: number[];
  chargeItemId?: number;
};

// Every linked Treatment must exist in the Tenant and must not be priced by another Charge Item.
export async function validateChargeItemTreatments({
  tenantId,
  treatmentIds,
  chargeItemId,
}: ChargeItemTreatmentsInput): Promise<ValidationResult<void>> {
  if (treatmentIds.length === 0) {
    return { success: true, data: undefined };
  }

  const treatments = await chargeItemRepository.findTreatmentLinks(tenantId, treatmentIds);
  const foundIds = new Set(treatments.map((treatment) => treatment.id));
  const missingIds = treatmentIds.filter((id) => !foundIds.has(id));

  if (missingIds.length > 0) {
    return { success: false, errors: missingIds.map((id) => `Treatment ${id} is Invalid.`) };
  }

  const takenTreatments = treatments.filter(
    (treatment) => treatment.chargeItemId !== null && treatment.chargeItemId !== chargeItemId
  );

  if (takenTreatments.length > 0) {
    return {
      success: false,
      status: StatusCodes.CONFLICT,
      errors: takenTreatments.map(
        (treatment) => `Treatment ${treatment.name} is already priced by another Charge Item.`
      ),
    };
  }

  return { success: true, data: undefined };
}
