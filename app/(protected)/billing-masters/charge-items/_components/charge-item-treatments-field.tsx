import { type RefObject, useState } from 'react';
import { useDebouncedValue } from '@tanstack/react-pacer';
import { PiXLight } from 'react-icons/pi';

import { useTreatmentsQuery } from '@/app/queries/treatments/useTreatments';
import { Button } from '@/components/ui/button';
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '@/components/ui/combobox';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import type { ChargeItemFormValues } from '../_utils/charge-item-form-schema';

type LinkedTreatment = ChargeItemFormValues['treatments'][number];

/** The Treatments a Procedure Charge Item prices: search to add one, or remove one from the list. */
export function ChargeItemTreatmentsField({
  value,
  onChange,
  portalContainer,
}: {
  value: LinkedTreatment[];
  onChange: (treatments: LinkedTreatment[]) => void;
  portalContainer: RefObject<HTMLElement | null>;
}) {
  const [search, setSearch] = useState('');
  const [debouncedSearch] = useDebouncedValue(search, { wait: 300 });
  const treatmentsQuery = useTreatmentsQuery({
    query: debouncedSearch.trim() || undefined,
    page: 1,
    limit: 50,
  });
  const linkedIds = new Set(value.map((treatment) => treatment.id));
  const options: LinkedTreatment[] = (treatmentsQuery.data?.data ?? []).filter(
    (treatment) => !linkedIds.has(treatment.id)
  );

  return (
    <Field>
      <FieldLabel htmlFor="charge-item-treatments">Treatments</FieldLabel>
      {value.length > 0 ? (
        <ul className="divide-y rounded-md border" aria-label="Linked Treatments">
          {value.map((treatment) => (
            <li key={treatment.id} className="flex items-center justify-between gap-2 px-3 py-1.5">
              <span className="min-w-0 text-sm">
                <span className="block truncate">{treatment.name}</span>
                <span className="text-muted-foreground block font-mono text-xs">
                  {treatment.code}
                </span>
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove ${treatment.name}`}
                onClick={() => onChange(value.filter((item) => item.id !== treatment.id))}
              >
                <PiXLight className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <Combobox<LinkedTreatment>
        items={options}
        filter={null}
        value={null}
        inputValue={search}
        itemToStringLabel={(treatment) => treatment.name}
        onValueChange={(treatment) => {
          if (!treatment) return;
          const { id, name, code } = treatment;
          onChange([...value, { id, name, code }]);
        }}
        onInputValueChange={(next, { reason }) => setSearch(reason === 'input-change' ? next : '')}
      >
        <ComboboxInput
          id="charge-item-treatments"
          className="w-full"
          placeholder="Search a Treatment to add"
        />
        <ComboboxContent portalContainer={portalContainer}>
          <ComboboxEmpty>
            {treatmentsQuery.isFetching ? 'Searching Treatments…' : 'No Treatments found.'}
          </ComboboxEmpty>
          <ComboboxList>
            {options.map((treatment) => (
              <ComboboxItem key={treatment.id} value={treatment}>
                <span>
                  <span className="block">{treatment.name}</span>
                  <span className="text-muted-foreground block font-mono text-xs">
                    {treatment.code}
                  </span>
                </span>
              </ComboboxItem>
            ))}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      {treatmentsQuery.isError ? (
        <FieldError>Treatments could not be loaded. Search again.</FieldError>
      ) : (
        <p className="text-muted-foreground text-xs">
          Billing a Visit for one of these Treatments suggests this Charge Item and its price.
        </p>
      )}
    </Field>
  );
}
