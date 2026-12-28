'use client';

import { useRef, useState } from 'react';
import { useDebouncedValue } from '@tanstack/react-pacer';
import { zodResolver } from '@hookform/resolvers/zod';
import { CiWarning } from 'react-icons/ci';
import { Controller, useForm } from 'react-hook-form';
import { toast } from 'sonner';

import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';
import type { Treatment } from '@/app/api/lib/modules/treatment/schemas/treatment-schema';
import { getApiErrorMessage } from '@/app/queries/api-error';
import { useSetAppointmentTreatment } from '@/app/queries/appointments/useSetAppointmentTreatment';
import { useTreatmentsQuery } from '@/app/queries/treatments/useTreatments';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '@/components/ui/combobox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { setTreatmentLabel } from '../../_utils/appointment-treatment';
import {
  setTreatmentFormSchema,
  type SetTreatmentFormValues,
} from '../../_utils/set-treatment-form-schema';

export function SetTreatmentDialog({
  appointment,
  onClose,
}: {
  appointment: Appointment;
  onClose: () => void;
}) {
  const [search, setSearch] = useState('');
  const dialogRef = useRef<HTMLDivElement>(null);
  const [debouncedSearch] = useDebouncedValue(search, { wait: 300 });
  const [selected, setSelected] = useState<Treatment | null>(null);
  const treatmentsQuery = useTreatmentsQuery({
    query: debouncedSearch || undefined,
    page: 1,
    limit: 100,
  });
  const setTreatment = useSetAppointmentTreatment();
  const currentNotes = appointment.notesForTherapist ?? '';
  const form = useForm<SetTreatmentFormValues>({
    mode: 'onTouched',
    defaultValues: { treatmentId: '', totalSessions: '', notesForTherapist: currentNotes },
    resolver: zodResolver(setTreatmentFormSchema),
  });

  // The current Treatment is no change, so it is not offered.
  const treatments = (treatmentsQuery.data?.data ?? []).filter(
    (treatment) => treatment.id !== appointment.treatment?.id
  );
  const options =
    selected && !treatments.some((treatment) => treatment.id === selected.id)
      ? [selected, ...treatments]
      : treatments;
  const isProcedure = appointment.bookingPath === 'PROCEDURE';
  // Only a Procedure starts a Plan, and only a Repeatable Treatment leaves its length open.
  const takesSessions = isProcedure && selected?.sessionStructure === 'REPEATABLE';
  const title = setTreatmentLabel(appointment);
  const { errors } = form.formState;

  async function save(values: SetTreatmentFormValues) {
    const notes = values.notesForTherapist.trim();
    const notesChanged = notes !== currentNotes;

    if (!values.treatmentId && !appointment.treatment) {
      form.setError('treatmentId', { message: 'Treatment is required.' });
      return;
    }
    if (!values.treatmentId && !notesChanged) {
      form.setError('treatmentId', { message: 'Choose a new Treatment or change the notes.' });
      return;
    }
    if (takesSessions && !values.totalSessions) {
      form.setError('totalSessions', { message: 'Number of Sessions is required.' });
      return;
    }

    try {
      await setTreatment.mutateAsync({
        appointmentId: appointment.id,
        patientId: appointment.patient.id,
        request: {
          ...(values.treatmentId ? { treatmentId: Number(values.treatmentId) } : {}),
          ...(takesSessions ? { totalSessions: Number(values.totalSessions) } : {}),
          ...(notesChanged ? { notesForTherapist: notes || null } : {}),
        },
      });
      toast.success(
        `${values.treatmentId ? 'Treatment' : 'Notes for Therapist'} saved for ${appointment.bookingNumber}.`
      );
      onClose();
    } catch (error) {
      form.setError('root', { type: 'server', message: getApiErrorMessage(error) });
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !setTreatment.isPending && onClose()}>
      <DialogContent ref={dialogRef} className="shadow-fluent-64 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {appointment.bookingNumber} · {appointment.patient.firstName}{' '}
            {appointment.patient.lastName} · MRN {appointment.patient.mrn}
          </DialogDescription>
        </DialogHeader>

        <form className="space-y-4" onSubmit={form.handleSubmit(save)}>
          {/* Scrolls on a short screen; the Treatment list opens in the dialog, outside it. */}
          <div className="-mx-1 max-h-[calc(100dvh-14rem)] space-y-4 overflow-y-auto px-1 pb-1">
            {appointment.treatment ? (
              <p className="text-sm">
                <span className="text-muted-foreground">Current Treatment: </span>
                <span className="font-medium">{appointment.treatment.name}</span>
              </p>
            ) : null}

            <Controller
              control={form.control}
              name="treatmentId"
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor="appointment-treatment">
                    {appointment.treatment ? (
                      'New Treatment'
                    ) : (
                      <>
                        Treatment{' '}
                        <span aria-hidden="true" className="text-destructive">
                          *
                        </span>
                      </>
                    )}
                  </FieldLabel>
                  <Combobox<Treatment>
                    items={options}
                    value={selected}
                    itemToStringLabel={(item) => `${item.name} · ${item.code}`}
                    itemToStringValue={(item) => String(item.id)}
                    onValueChange={(treatment) => {
                      setSelected(treatment);
                      field.onChange(treatment ? String(treatment.id) : '');
                      form.setValue('totalSessions', String(treatment?.defaultTotalSessions ?? ''));
                      form.clearErrors();
                    }}
                    onInputValueChange={setSearch}
                  >
                    <ComboboxInput
                      id="appointment-treatment"
                      className="w-full"
                      placeholder="Search Treatment name or code"
                      aria-required={!appointment.treatment}
                      aria-invalid={fieldState.invalid}
                      disabled={setTreatment.isPending}
                      onBlur={field.onBlur}
                      showClear
                    />
                    <ComboboxContent portalContainer={dialogRef}>
                      <ComboboxEmpty>
                        {treatmentsQuery.isFetching
                          ? 'Searching Treatments…'
                          : 'No Treatments found.'}
                      </ComboboxEmpty>
                      <ComboboxList>
                        {options.map((treatment) => (
                          <ComboboxItem key={treatment.id} value={treatment}>
                            <span>
                              <span className="block font-medium">{treatment.name}</span>
                              <span className="text-muted-foreground block font-mono text-xs">
                                {treatment.code}
                              </span>
                            </span>
                          </ComboboxItem>
                        ))}
                      </ComboboxList>
                    </ComboboxContent>
                  </Combobox>
                  {appointment.treatment ? (
                    <FieldDescription>
                      Leave empty to keep the current Treatment and change only the notes.
                    </FieldDescription>
                  ) : null}
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />

            {treatmentsQuery.isError ? (
              <Alert variant="destructive">
                <CiWarning className="size-4" />
                <AlertTitle>Could not load Treatments</AlertTitle>
                <AlertDescription>
                  <p>{getApiErrorMessage(treatmentsQuery.error)}</p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="mt-2"
                    onClick={() => void treatmentsQuery.refetch()}
                  >
                    Retry
                  </Button>
                </AlertDescription>
              </Alert>
            ) : null}

            {takesSessions ? (
              <Field data-invalid={Boolean(errors.totalSessions)}>
                <FieldLabel htmlFor="appointment-treatment-sessions">
                  Number of Sessions{' '}
                  <span aria-hidden="true" className="text-destructive">
                    *
                  </span>
                </FieldLabel>
                <Input
                  id="appointment-treatment-sessions"
                  type="number"
                  min={1}
                  max={100}
                  step={1}
                  inputMode="numeric"
                  aria-required
                  aria-invalid={Boolean(errors.totalSessions)}
                  {...form.register('totalSessions')}
                />
                <FieldError errors={[errors.totalSessions]} />
              </Field>
            ) : null}

            <Field data-invalid={Boolean(errors.notesForTherapist)}>
              <FieldLabel htmlFor="appointment-notes-for-therapist">Notes for Therapist</FieldLabel>
              <Textarea
                id="appointment-notes-for-therapist"
                rows={3}
                disabled={setTreatment.isPending}
                placeholder="Anything the Therapist should know or do, such as the oil, pressure or areas to avoid"
                aria-invalid={Boolean(errors.notesForTherapist)}
                {...form.register('notesForTherapist', {
                  // Notes alone can be saved, so typing them answers a missing Treatment.
                  onChange: () => appointment.treatment && form.clearErrors('treatmentId'),
                })}
              />
              <FieldError errors={[errors.notesForTherapist]} />
            </Field>

            {isProcedure ? (
              <p className="text-muted-foreground text-sm">
                The date, time, Room and Therapist stay the same. If the Patient already has a
                current Treatment Plan for this Treatment, its next Session is booked instead of a
                new Plan.
              </p>
            ) : null}

            {errors.root?.message ? (
              <Alert variant="destructive">
                <CiWarning className="size-4" />
                <AlertTitle>Could not save the Treatment</AlertTitle>
                <AlertDescription>{errors.root.message}</AlertDescription>
              </Alert>
            ) : null}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={setTreatment.isPending}
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={setTreatment.isPending}
              aria-busy={setTreatment.isPending}
            >
              {setTreatment.isPending ? 'Saving…' : 'Save Treatment'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
