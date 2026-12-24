import { useState } from 'react';

import type { ChargeItem } from '@/app/api/lib/modules/charge-item/schemas/charge-item-schema';
import { formatMoney } from '@/app/(protected)/billing/_utils/invoice-display';
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxInput,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
} from '@/components/ui/combobox';

import {
  isEffectiveOn,
  listVisitChargeItems,
  VISIT_CHARGE_OPTIONS,
} from '../_utils/visit-charge-options';

export type ChargeItemSearch = {
  error: boolean;
  searching: boolean;
  results: ChargeItem[];
  onSearch: (query: string) => void;
};

type ChargeItemGroup = { label: string; items: ChargeItem[] };

/** Offers the Visit services first; typing searches every active Charge Item on the server. */
export function VisitChargeItemCombobox({
  id,
  value,
  search,
  invalid,
  disabled,
  visitDate,
  chargeItems,
  treatmentChargeItem,
  priceOf,
  onBlur,
  onSelect,
}: {
  id: string;
  value: ChargeItem | null;
  search: ChargeItemSearch;
  invalid: boolean;
  disabled: boolean;
  visitDate: string | null;
  chargeItems: ChargeItem[];
  treatmentChargeItem: ChargeItem | null;
  priceOf: (item: ChargeItem) => number;
  onBlur: () => void;
  onSelect: (item: ChargeItem) => void;
}) {
  const [query, setQuery] = useState('');
  const groups = query
    ? [{ label: 'Search results', items: search.searching ? [] : search.results }]
    : offeredGroups(chargeItems, treatmentChargeItem, visitDate);
  const shownGroups = groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => isEffectiveOn(item, visitDate)),
    }))
    .filter((group) => group.items.length > 0);

  return (
    <Combobox<ChargeItem>
      items={shownGroups.flatMap((group) => group.items)}
      filter={null}
      value={value}
      disabled={disabled}
      itemToStringLabel={(item) => `${item.code} · ${item.name}`}
      isItemEqualToValue={(item, selected) => item.id === selected.id}
      onValueChange={(item) => {
        // Emptying the text starts a new search; it does not drop the chosen item.
        if (item) onSelect(item);
      }}
      onInputValueChange={(text, { reason }) => {
        const next = reason === 'input-change' ? text.trim() : '';
        setQuery(next);
        search.onSearch(next);
      }}
    >
      <ComboboxInput
        id={id}
        className="w-full"
        placeholder="Search name or code"
        disabled={disabled}
        aria-required
        aria-invalid={invalid || undefined}
        onBlur={onBlur}
      />
      <ComboboxContent>
        <ComboboxEmpty>
          {!query
            ? 'Type to search Charge Items.'
            : search.searching
              ? 'Searching Charge Items…'
              : search.error
                ? 'Charge Items could not be searched. Try again.'
                : 'No Charge Items found.'}
        </ComboboxEmpty>
        <ComboboxList>
          {shownGroups.map((group) => (
            <ComboboxGroup key={group.label}>
              <ComboboxLabel>{group.label}</ComboboxLabel>
              {group.items.map((item) => (
                <ComboboxItem key={item.id} value={item}>
                  <span className="flex min-w-0 flex-1 items-baseline justify-between gap-3">
                    <span>
                      <span className="block">{item.name}</span>
                      <span className="text-muted-foreground block font-mono text-xs">
                        {item.code}
                      </span>
                    </span>
                    <span className="tabular-nums">{formatMoney(priceOf(item))}</span>
                  </span>
                </ComboboxItem>
              ))}
            </ComboboxGroup>
          ))}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}

function offeredGroups(
  chargeItems: ChargeItem[],
  treatmentChargeItem: ChargeItem | null,
  visitDate: string | null
): ChargeItemGroup[] {
  const others = chargeItems.filter((item) => item.id !== treatmentChargeItem?.id);

  return [
    { label: 'Booked Treatment', items: treatmentChargeItem ? [treatmentChargeItem] : [] },
    ...VISIT_CHARGE_OPTIONS.map((option) => ({
      label: option.label,
      items: listVisitChargeItems(others, option.value, visitDate),
    })),
  ];
}
