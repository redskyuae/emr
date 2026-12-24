'use client';

import { Controller, type Control } from 'react-hook-form';

import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { EditAppointmentFormValues, EditOption } from '../_utils/edit-appointment-form';

export function EditAppointmentSelect({
  name,
  label,
  control,
  options,
  disabled,
  description,
}: {
  name: Exclude<keyof EditAppointmentFormValues, 'remarks'>;
  label: string;
  control: Control<EditAppointmentFormValues>;
  options: EditOption[];
  disabled: boolean;
  description?: string;
}) {
  const id = `edit-appointment-${name}`;

  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <Field>
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          <Select value={field.value} onValueChange={field.onChange} disabled={disabled}>
            <SelectTrigger id={id} className="w-full" onBlur={field.onBlur}>
              <SelectValue placeholder={`Select ${label}`} />
            </SelectTrigger>
            <SelectContent>
              {options.map((option) => (
                <SelectItem key={option.value} value={option.value} disabled={option.disabled}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {description ? <FieldDescription>{description}</FieldDescription> : null}
        </Field>
      )}
    />
  );
}
