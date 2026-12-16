'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { CiFileOn, CiWarning } from 'react-icons/ci';
import { PiArrowsClockwiseLight, PiFileXlsLight } from 'react-icons/pi';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';

import type { AppointmentExportFormat } from '@/app/api/v1/appointments/export/types';
import { getApiErrorMessage } from '@/app/queries/api-error';
import { useDownloadTherapistDayExport } from '@/app/queries/appointments/useDownloadTherapistDayExport';
import { useTherapistsQuery } from '@/app/queries/therapists/useTherapists';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldTitle,
} from '@/components/ui/field';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Skeleton } from '@/components/ui/skeleton';
import { captureAnalyticsEvent } from '@/lib/analytics/analytics-client';
import { formatLongDisplayDate } from '../../_utils/appointment-date';
import {
  therapistDayExportFormSchema,
  type TherapistDayExportFormInput,
  type TherapistDayExportFormValues,
} from '../../_utils/therapist-day-export-form-schema';

const SCOPES = [
  {
    value: 'all',
    label: 'All Therapists',
    description: 'Every Therapist booked that day, then the Appointments with no Therapist.',
  },
  {
    value: 'selected',
    label: 'Choose Therapists',
    description: 'Only the Therapists you tick, each listed even with nothing booked.',
  },
] as const;

export function TherapistDayExportDialog({
  date,
  therapistId,
  onClose,
}: {
  /** The day on the board, `DD-MM-YYYY`. */
  date: string;
  /** The board's Therapist filter, ticked to start with. */
  therapistId: number | undefined;
  onClose: () => void;
}) {
  const form = useForm<TherapistDayExportFormInput, unknown, TherapistDayExportFormValues>({
    mode: 'onTouched',
    defaultValues: {
      scope: therapistId ? 'selected' : 'all',
      therapistIds: therapistId ? [therapistId] : [],
    },
    resolver: zodResolver(therapistDayExportFormSchema),
  });
  const scope = useWatch({ control: form.control, name: 'scope' });
  const therapistsQuery = useTherapistsQuery({ page: 1, limit: 999 });
  const therapists = therapistsQuery.data?.data ?? [];
  // Without the list nobody can be ticked; All Therapists still downloads, as it needs no list.
  const lookupFailed = therapistsQuery.isError && !therapistsQuery.data;
  const exportMutation = useDownloadTherapistDayExport();
  const pendingFormat = exportMutation.isPending ? exportMutation.variables?.format : undefined;

  async function download(format: AppointmentExportFormat, values: TherapistDayExportFormValues) {
    form.clearErrors('root');

    try {
      await exportMutation.mutateAsync({ format, slotDate: date, ...values });
      captureAnalyticsEvent('export_downloaded', { export: 'therapist_day', format });
      toast.success(`${format === 'excel' ? 'Excel' : 'PDF'} downloaded.`);
      onClose();
    } catch (error) {
      const message = getApiErrorMessage(error);
      form.setError('root', { type: 'server', message });
      toast.error(message);
    }
  }

  const isPending = exportMutation.isPending;
  const cannotDownload = isPending || (scope === 'selected' && lookupFailed);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !isPending) onClose();
      }}
    >
      <DialogContent className="shadow-fluent-64 min-w-0 overflow-hidden sm:max-w-lg">
        <DialogHeader className="min-w-0">
          <DialogTitle>Download Therapist Day Schedule</DialogTitle>
          <DialogDescription>
            {`The Appointments of ${formatLongDisplayDate(date)}, grouped by Therapist.`}
          </DialogDescription>
        </DialogHeader>

        <form className="contents" onSubmit={(event) => event.preventDefault()}>
          <Controller
            control={form.control}
            name="scope"
            render={({ field }) => (
              <RadioGroup
                aria-label="Therapists to include"
                value={field.value}
                disabled={isPending}
                onValueChange={(value) => {
                  field.onChange(value);
                  form.clearErrors('therapistIds');
                }}
                className="grid gap-2 sm:grid-cols-2"
              >
                {SCOPES.map((option) => (
                  <FieldLabel key={option.value} htmlFor={`therapist-day-scope-${option.value}`}>
                    <Field orientation="horizontal">
                      <RadioGroupItem
                        id={`therapist-day-scope-${option.value}`}
                        value={option.value}
                      />
                      <FieldContent>
                        <FieldTitle>{option.label}</FieldTitle>
                        <FieldDescription className="text-xs">
                          {option.description}
                        </FieldDescription>
                      </FieldContent>
                    </Field>
                  </FieldLabel>
                ))}
              </RadioGroup>
            )}
          />

          {scope === 'selected' && lookupFailed ? (
            <Alert variant="destructive">
              <CiWarning className="size-4" />
              <AlertTitle>Could not load the Therapists</AlertTitle>
              <AlertDescription>
                <p>
                  {`${getApiErrorMessage(therapistsQuery.error)} Try again, or choose All Therapists to download without picking.`}
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-2"
                  disabled={therapistsQuery.isFetching}
                  onClick={() => void therapistsQuery.refetch()}
                >
                  <PiArrowsClockwiseLight className="size-4" aria-hidden="true" />
                  {therapistsQuery.isFetching ? 'Retrying...' : 'Retry'}
                </Button>
              </AlertDescription>
            </Alert>
          ) : null}

          {scope === 'selected' && !lookupFailed ? (
            <Controller
              control={form.control}
              name="therapistIds"
              render={({ field, fieldState }) => (
                <Field className="min-w-0" data-invalid={fieldState.invalid}>
                  <div className="flex items-center justify-between gap-2">
                    <FieldLabel id="therapist-day-therapists">
                      Therapists
                      <span className="text-destructive" aria-hidden="true">
                        *
                      </span>
                    </FieldLabel>
                    <div className="flex gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={isPending || therapists.length === 0}
                        onClick={() => {
                          field.onChange(therapists.map(({ id }) => id));
                          form.clearErrors('therapistIds');
                        }}
                      >
                        Select all
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={isPending || field.value.length === 0}
                        onClick={() => field.onChange([])}
                      >
                        Clear
                      </Button>
                    </div>
                  </div>
                  <div
                    role="group"
                    aria-labelledby="therapist-day-therapists"
                    className="max-h-64 divide-y overflow-y-auto rounded-lg border"
                  >
                    {therapistsQuery.isLoading
                      ? Array.from({ length: 4 }, (_, index) => (
                          <div key={index} className="flex items-center gap-3 p-3">
                            <Skeleton className="size-4" />
                            <Skeleton className="h-4 w-40" />
                          </div>
                        ))
                      : therapists.map((therapist) => (
                          <label
                            key={therapist.id}
                            className="hover:bg-muted/50 flex cursor-pointer items-center gap-3 p-3"
                          >
                            <Checkbox
                              checked={field.value.includes(therapist.id)}
                              disabled={isPending}
                              onCheckedChange={(checked) => {
                                field.onChange(
                                  checked === true
                                    ? [...field.value, therapist.id]
                                    : field.value.filter((id) => id !== therapist.id)
                                );
                                field.onBlur();
                              }}
                            />
                            <span className="min-w-0 flex-1 truncate">{therapist.name}</span>
                            {therapist.isActive ? null : (
                              <span className="text-muted-foreground text-xs">Inactive</span>
                            )}
                          </label>
                        ))}
                  </div>
                  <p className="text-muted-foreground text-xs">
                    {`${field.value.length} of ${therapists.length} Therapists selected`}
                  </p>
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
          ) : null}

          {form.formState.errors.root ? (
            <Alert variant="destructive">
              <CiWarning className="size-4" />
              <AlertTitle>Could not download the schedule</AlertTitle>
              <AlertDescription>{form.formState.errors.root.message}</AlertDescription>
            </Alert>
          ) : null}

          <DialogFooter className="min-w-0">
            <Button type="button" variant="outline" disabled={isPending} onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={cannotDownload}
              aria-busy={pendingFormat === 'excel'}
              onClick={form.handleSubmit((values) => download('excel', values))}
            >
              <PiFileXlsLight className="size-4" aria-hidden="true" />
              {pendingFormat === 'excel' ? 'Generating Excel...' : 'Download Excel'}
            </Button>
            <Button
              type="button"
              disabled={cannotDownload}
              aria-busy={pendingFormat === 'pdf'}
              onClick={form.handleSubmit((values) => download('pdf', values))}
            >
              <CiFileOn className="size-4" aria-hidden="true" />
              {pendingFormat === 'pdf' ? 'Generating PDF...' : 'Download PDF'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
