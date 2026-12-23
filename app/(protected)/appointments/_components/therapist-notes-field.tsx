'use client';

import { Field, FieldLabel } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';

export function TherapistNotesField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="border-t pt-4">
      <Field>
        <FieldLabel htmlFor="therapist-notes">Therapist Notes</FieldLabel>
        <Textarea
          id="therapist-notes"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="Note how the session went, the Patient's response and anything to follow up next time…"
          rows={5}
          className="min-h-28 w-full resize-y"
        />
      </Field>
    </div>
  );
}

export function TherapistNotesFieldSkeleton() {
  return (
    <div className="space-y-2 border-t pt-4">
      <Skeleton className="h-4 w-28" />
      <Skeleton className="h-28 w-full" />
    </div>
  );
}
