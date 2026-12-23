'use client';

import { useState } from 'react';

import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '@/components/ui/combobox';
import { tenantTimeZoneOptions, timeZoneLabel } from '@/lib/tenant-time-zone';

function timeZoneLabels(include: string) {
  const now = new Date();

  return new Map(tenantTimeZoneOptions(include).map((zone) => [zone, timeZoneLabel(zone, now)]));
}

/** Searchable list of IANA time zones, shown as "Asia/Dubai (GMT+4)". Search matches either part. */
export function TimeZoneCombobox({
  id,
  value,
  onValueChange,
  disabled,
  invalid,
  describedBy,
}: {
  id: string;
  value: string;
  onValueChange: (timeZone: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
}) {
  // Built once: ~400 zones, each with its current UTC offset. The starting value is always listed.
  const [labels] = useState(() => timeZoneLabels(value));
  const items = Array.from(labels.keys());

  return (
    <Combobox<string>
      items={items}
      value={value}
      disabled={disabled}
      itemToStringLabel={(zone) => labels.get(zone) ?? zone}
      onValueChange={(zone) => {
        if (zone) onValueChange(zone);
      }}
    >
      <ComboboxInput
        id={id}
        className="h-10 w-full"
        placeholder="Search a city or GMT offset"
        disabled={disabled}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
      />
      <ComboboxContent>
        <ComboboxEmpty>No time zones found.</ComboboxEmpty>
        <ComboboxList>
          {(zone: string) => (
            <ComboboxItem key={zone} value={zone}>
              {labels.get(zone) ?? zone}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
