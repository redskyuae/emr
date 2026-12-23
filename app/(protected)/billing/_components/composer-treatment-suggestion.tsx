import { PiPlusLight } from 'react-icons/pi';

import type { ChargeItem } from '@/app/api/lib/modules/charge-item/schemas/charge-item-schema';
import { useChargeItemsQuery } from '@/app/queries/billing/charge-items/useChargeItems';
import { useVisitQuery } from '@/app/queries/visits/useVisit';
import { useVisitsQuery } from '@/app/queries/visits/useVisits';
import { Button } from '@/components/ui/button';
import { formatMoney } from '../_utils/invoice-display';

/** Offers the Charge Item that prices the linked Visit's Treatment, until it is on the Invoice. */
export function ComposerTreatmentSuggestion({
  today,
  visitId,
  patientId,
  onAdd,
  addedChargeItemIds,
}: {
  today: string;
  visitId: number;
  patientId: number;
  onAdd: (chargeItem: ChargeItem) => void;
  addedChargeItemIds: number[];
}) {
  // The same list the Visit picker loads, so this reads it from the cache. It holds only the newest
  // Visits, and billing can start from an older one, which is then loaded by id.
  const visitsQuery = useVisitsQuery({ page: 1, limit: 50, patientId });
  const listedVisit = visitsQuery.data?.data.find((visit) => visit.id === visitId);
  const olderVisitQuery = useVisitQuery(visitId, {
    enabled: visitsQuery.isSuccess && !listedVisit,
  });
  const visit = listedVisit ?? olderVisitQuery.data;
  const treatment = visit?.patient.id === patientId ? (visit.treatment ?? null) : null;
  const chargeItemsQuery = useChargeItemsQuery(
    { page: 1, limit: 1, isActive: true, treatmentId: treatment?.id },
    { enabled: treatment !== null }
  );
  const chargeItem = treatment ? chargeItemsQuery.data?.data[0] : undefined;

  if (
    !treatment ||
    !chargeItem ||
    addedChargeItemIds.includes(chargeItem.id) ||
    (chargeItem.effectiveDate && chargeItem.effectiveDate > today)
  ) {
    return null;
  }

  return (
    <div className="bg-accent/50 flex flex-wrap items-center justify-between gap-3 rounded-md border p-3">
      <p className="text-sm">
        <span className="text-muted-foreground block text-xs">
          Price for {treatment.name} on this Visit
        </span>
        {chargeItem.name} · {chargeItem.code} · {formatMoney(chargeItem.unitPrice)}
      </p>
      <Button type="button" variant="outline" size="sm" onClick={() => onAdd(chargeItem)}>
        <PiPlusLight className="size-4" /> Add this Charge
      </Button>
    </div>
  );
}
