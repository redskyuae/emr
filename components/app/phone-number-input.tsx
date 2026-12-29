'use client';

import { useState, type ComponentProps } from 'react';
import { defaultFilter } from 'cmdk';
import * as Flags from 'country-flag-icons/react/3x2';
import { PiCaretDownFill } from 'react-icons/pi';

import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { InputGroup, InputGroupInput } from '@/components/ui/input-group';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  getPhoneCountry,
  joinPhoneNumber,
  normalisePhone,
  PHONE_COUNTRIES,
  splitPhoneNumber,
} from '@/lib/phone-numbers';

// SVG rather than emoji flags, which Windows browsers show as two letters.
function CountryFlag({ iso }: { iso: string }) {
  const Flag = Flags[iso as keyof typeof Flags];

  return <Flag aria-hidden="true" className="ring-foreground/10 h-4! w-6! rounded-xs ring-1" />;
}

// Digits match the start of the calling code, the exact code first; anything
// else is matched on the name, so "uae" and "india" both work.
function filterCountry(value: string, search: string) {
  const code = search.trim().replace(/^\+/, '');

  if (!/^\d+$/.test(code)) {
    return defaultFilter(value, search);
  }

  const dialCode = value.slice(value.indexOf('+') + 1);

  if (dialCode === code) {
    return 1;
  }

  return dialCode.startsWith(code) ? 0.5 : 0;
}

type PhoneNumberInputProps = Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'type'> & {
  id: string;
  /** The stored phone, `+<country code><number>`, or an empty string. */
  value: string;
  onChange: (phone: string) => void;
};

/**
 * The one phone field: country flag picker, calling code and number in a single
 * box. A saved phone in an older format is shown split into its parts and is
 * only rewritten when the user changes it.
 */
export function PhoneNumberInput({
  id,
  value,
  onChange,
  disabled,
  ...props
}: PhoneNumberInputProps) {
  const saved = splitPhoneNumber(value);
  const [open, setOpen] = useState(false);
  // An empty phone holds no calling code, so the picked country is kept here.
  const [emptyCountry, setEmptyCountry] = useState(saved.country);
  const country = value ? saved.country : emptyCountry;
  const { name, dialCode } = getPhoneCountry(country)!;

  function changePhone(iso: string, digits: string) {
    const phone = joinPhoneNumber(iso, digits);

    setEmptyCountry(iso);
    onChange(splitPhoneNumber(phone).number ? phone : '');
  }

  function changeText(text: string) {
    const compact = text.replace(/[\s().-]/g, '');

    // A pasted or autofilled full number brings its own country code.
    if (/^(\+|00)/.test(compact)) {
      const result = normalisePhone(compact);

      if (result.success) {
        const pasted = splitPhoneNumber(result.phone);
        changePhone(pasted.country, pasted.number);
        return;
      }
    }

    changePhone(country, text.replace(/\D/g, ''));
  }

  return (
    <InputGroup>
      {/* Modal, so the list still scrolls when the field is inside a Sheet. */}
      <Popover modal open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            role="combobox"
            disabled={disabled}
            aria-expanded={open}
            aria-label={`Country code: ${name} +${dialCode}`}
            className="border-r-input h-full shrink-0 gap-1.5 rounded-r-none px-2.5"
          >
            <CountryFlag iso={country} />
            <PiCaretDownFill aria-hidden="true" className="text-muted-foreground size-2.5" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)] p-0">
          <Command filter={filterCountry}>
            <CommandInput placeholder="Search country or code…" />
            <CommandList>
              <CommandEmpty>No country matches.</CommandEmpty>
              {PHONE_COUNTRIES.map((option) => (
                <CommandItem
                  key={option.iso}
                  value={`${option.name} ${option.iso} +${option.dialCode}`}
                  data-checked={option.iso === country}
                  onSelect={() => {
                    changePhone(option.iso, value ? saved.number : '');
                    setOpen(false);
                  }}
                >
                  <CountryFlag iso={option.iso} />
                  <span className="min-w-0 flex-1 truncate">{option.name}</span>
                  <span className="text-muted-foreground text-xs tabular-nums">
                    +{option.dialCode}
                  </span>
                </CommandItem>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      <label htmlFor={id} className="cursor-text pl-3 text-base tabular-nums md:text-sm">
        +{dialCode}
      </label>
      <InputGroupInput
        autoComplete="tel"
        {...props}
        id={id}
        type="tel"
        disabled={disabled}
        value={value ? saved.number : ''}
        onChange={(event) => changeText(event.target.value)}
        className="pl-1.5 tabular-nums"
      />
    </InputGroup>
  );
}
