'use client';

import { CiChat1 } from 'react-icons/ci';
import { PiCaretDownLight } from 'react-icons/pi';
import { Controller, useFormState, type Control } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import type { BookAppointmentFormValues } from '../_utils/book-appointment-form-schema';

function RemarksField({ control }: { control: Control<BookAppointmentFormValues> }) {
  return (
    <Controller
      control={control}
      name="remarks"
      render={({ field, fieldState }) => (
        <Field data-invalid={fieldState.invalid}>
          <FieldLabel htmlFor="appointment-remarks">Remarks</FieldLabel>
          <Textarea
            id="appointment-remarks"
            placeholder="Add a short note for the care team…"
            rows={2}
            {...field}
            aria-invalid={fieldState.invalid}
          />
        </Field>
      )}
    />
  );
}

/** Always open for a Procedure; a Consultation keeps it folded away until it is needed. */
export function BookingRemarks({
  control,
  isProcedure,
}: {
  control: Control<BookAppointmentFormValues>;
  isProcedure: boolean;
}) {
  const { errors } = useFormState({ control, name: 'remarks' });
  const error = errors.remarks ? <FieldError errors={[errors.remarks]} /> : null;

  if (isProcedure) {
    return (
      <div className="bg-card space-y-2 rounded-xl border p-4">
        <RemarksField control={control} />
        {error}
      </div>
    );
  }

  return (
    <Collapsible className="bg-card rounded-xl border">
      <CollapsibleTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          className="group h-auto w-full justify-start gap-2 p-4"
        >
          <CiChat1 className="text-muted-foreground size-4" /> Operational remarks
          <span className="text-muted-foreground text-xs font-normal">Optional</span>
          <PiCaretDownLight className="ml-auto size-4 group-data-[state=open]:rotate-180" />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="px-4 pb-4">
        <RemarksField control={control} />
      </CollapsibleContent>
      {error ? <div className="px-4 pb-3">{error}</div> : null}
    </Collapsible>
  );
}
