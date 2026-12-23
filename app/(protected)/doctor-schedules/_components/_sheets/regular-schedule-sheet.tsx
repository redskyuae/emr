'use client';

import { useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';

import { getApiErrorMessage, getApiErrors } from '@/app/queries/api-error';
import { useSaveRegularDoctorSchedule } from '@/app/queries/doctor-schedules/useSaveRegularDoctorSchedule';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { resolveDoctorDay, type RosterSchedule } from '@/lib/doctor-roster';

import {
  createRegularScheduleFormSchema,
  emptyPattern,
  findRegularSchedule,
  repeatWeekOf,
  toPattern,
  toScheduleDays,
  type RegularScheduleFormValues,
} from '../../_utils/regular-schedule-form';
import {
  countOf,
  datesBetween,
  formatDay,
  isDateOnly,
  isSamePlan,
  scheduleImpact,
} from '../../_utils/roster-view';
import { sortServerErrors } from '../../_utils/server-errors';
import {
  DoctorField,
  FormError,
  RequiredInputField,
  RequiredMark,
  ScheduleImpact,
  ServerErrors,
  type ScheduleSheetContext,
} from '../schedule-form-parts';
import { useBookedAppointments } from '../use-booked-appointments';
import { WeekPatternFields, type RotaOption } from '../week-pattern-fields';

const SLOT_DURATIONS = [5, 10, 15, 20, 25, 30, 40, 45, 60, 90, 120];
const DEFAULT_SLOT_DURATION = '30';
/** Which field an API error is about. */
const ERROR_FIELDS = [
  ['doctorId', /^Doctor (ID|\d+)\b/],
  ['slotToDate', /^Slot to date\b/],
  ['slotFromDate', /^Slot from date\b/],
  ['slotDurationMinutes', /^Slot duration\b/],
  ['pattern', /\bDoctor rotas?\b|^Choose hours\b|^Days\b|\bcycle day\b/i],
] as const;

type RegularScheduleSheetProps = ScheduleSheetContext & {
  open: boolean;
  rotas: RotaOption[];
  doctorId: number | null;
  onClose: () => void;
  onSaved: (fromDate: string) => void;
};

export function RegularScheduleSheet({ open, onClose, ...props }: RegularScheduleSheetProps) {
  return (
    <Sheet open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <SheetContent
        side="right"
        onPointerDownOutside={(event) => event.preventDefault()}
        className="shadow-fluent-64 gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl"
      >
        <SheetHeader className="border-b p-5 pr-12">
          <SheetTitle className="text-xl">Regular Schedule</SheetTitle>
          <SheetDescription>The normal pattern, repeated until the end date.</SheetDescription>
        </SheetHeader>
        <RegularScheduleForm {...props} onClose={onClose} />
      </SheetContent>
    </Sheet>
  );
}

function RegularScheduleForm({
  today,
  rotas,
  roster,
  doctors,
  onClose,
  onSaved,
  doctorId: initialDoctorId,
  coverOpening,
  canSeeAppointments,
  scheduledDoctorIds,
}: Omit<RegularScheduleSheetProps, 'open'>) {
  const saveMutation = useSaveRegularDoctorSchedule();
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const [schema] = useState(() => createRegularScheduleFormSchema(today));

  // The pattern a Doctor works now is the starting point for changing it.
  function defaultsFor(doctorId: number | null, slotFromDate: string): RegularScheduleFormValues {
    const current =
      doctorId === null
        ? undefined
        : findRegularSchedule(roster.schedules, doctorId, slotFromDate || today);

    return {
      slotFromDate,
      doctorId: doctorId === null ? '' : String(doctorId),
      cycleWeeks: current?.cycleWeeks === 2 ? 2 : 1,
      slotToDate: current?.slotToDate ?? '',
      pattern: current ? toPattern(current) : emptyPattern(),
      slotDurationMinutes: current ? String(current.slotDurationMinutes) : DEFAULT_SLOT_DURATION,
    };
  }

  const form = useForm<RegularScheduleFormValues>({
    mode: 'onTouched',
    resolver: zodResolver(schema),
    defaultValues: defaultsFor(initialDoctorId, today),
  });
  const { errors, isSubmitting } = form.formState;
  const values = useWatch({ control: form.control }) as RegularScheduleFormValues;
  const doctorId = Number(values.doctorId);

  // Hours a schedule already uses stay in the list even if their Doctor Rota was switched off.
  const options = useMemo(() => {
    const byId = new Map(rotas.map((rota) => [rota.id, rota]));

    for (const { rotaDetails } of roster.schedules.filter((s) => s.doctorId === doctorId)) {
      for (const { rotaId, rotaName, toTime, fromTime } of rotaDetails) {
        if (!byId.has(rotaId)) byId.set(rotaId, { id: rotaId, name: rotaName, toTime, fromTime });
      }
    }

    return [...byId.values()].sort(
      (left, right) =>
        left.fromTime.localeCompare(right.fromTime) || left.toTime.localeCompare(right.toTime)
    );
  }, [doctorId, rotas, roster.schedules]);

  const isReady = schema.safeParse(values).success;
  const dates = isReady ? datesBetween(values.slotFromDate, values.slotToDate) : [];
  // The whole period is saved, so all of it is checked even where the preview stops earlier.
  const period = { fromDate: values.slotFromDate, toDate: values.slotToDate };
  const booked = useBookedAppointments(period, { isReady, canSeeAppointments });
  const draft: RosterSchedule = {
    doctorId,
    cycleWeeks: values.cycleWeeks,
    slotToDate: values.slotToDate,
    slotFromDate: values.slotFromDate,
    slotDurationMinutes: Number(values.slotDurationMinutes),
    rotaDetails: options.map(({ id, name, ...times }) => ({
      rotaId: id,
      rotaName: name,
      ...times,
    })),
    cycleDays: toScheduleDays(values.pattern, values.cycleWeeks).flatMap(({ cycleDay, rotaIds }) =>
      rotaIds.map((rotaId) => ({ rotaId, cycleDay }))
    ),
  };
  const after = {
    ...roster,
    schedules: [draft, ...roster.schedules.filter((schedule) => schedule.doctorId !== doctorId)],
  };
  const changes = dates.map((date) => ({
    before: resolveDoctorDay({ ...roster, doctorId, date }),
    after: resolveDoctorDay({ ...after, doctorId, date }),
  }));
  const changedDays = changes.filter(
    (change) => !isSamePlan(change.before.regular, change.after.regular)
  ).length;
  const customDays = changes.filter((change) => change.before.custom).length;
  const continuesAfter = roster.schedules.some(
    (schedule) => schedule.doctorId === doctorId && schedule.slotToDate > values.slotToDate
  );

  const onSubmit = form.handleSubmit(async (data) => {
    setServerErrors([]);

    try {
      await saveMutation.mutateAsync({
        doctorId: Number(data.doctorId),
        cycleWeeks: data.cycleWeeks,
        slotToDate: data.slotToDate,
        slotFromDate: data.slotFromDate,
        days: toScheduleDays(data.pattern, data.cycleWeeks),
        slotDurationMinutes: Number(data.slotDurationMinutes),
      });
      const name = doctors.find((doctor) => String(doctor.id) === data.doctorId)?.name;
      toast.success(`Regular Schedule saved for ${name} from ${formatDay(data.slotFromDate)}.`);
      onSaved(data.slotFromDate);
    } catch (error) {
      const { general, byField } = sortServerErrors(getApiErrors(error), ERROR_FIELDS);
      setServerErrors(general);
      byField.forEach(({ field, message }) => form.setError(field, { type: 'server', message }));
      toast.error(getApiErrorMessage(error));
    }
  });

  return (
    <>
      <ScrollArea className="min-h-0 flex-1">
        <form noValidate id="regular-schedule-form" onSubmit={onSubmit} className="space-y-5 p-5">
          <ServerErrors errors={serverErrors} />
          <DoctorField
            id="regular-doctor"
            doctors={doctors}
            disabled={isSubmitting}
            error={errors.doctorId?.message}
            {...form.register('doctorId', {
              onChange: (event) =>
                form.reset(
                  defaultsFor(
                    event.target.value ? Number(event.target.value) : null,
                    form.getValues('slotFromDate')
                  )
                ),
            })}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <RequiredInputField
              type="date"
              min={today}
              label="Apply from"
              id="regular-from-date"
              disabled={isSubmitting}
              error={errors.slotFromDate?.message}
              {...form.register('slotFromDate')}
            />
            <RequiredInputField
              type="date"
              min={values.slotFromDate || today}
              label="Until"
              id="regular-to-date"
              disabled={isSubmitting}
              error={errors.slotToDate?.message}
              {...form.register('slotToDate')}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Controller
              name="cycleWeeks"
              control={form.control}
              render={({ field }) => (
                <Field>
                  <FieldLabel id="regular-repeats">
                    Repeats <RequiredMark />
                  </FieldLabel>
                  <ToggleGroup
                    size="lg"
                    type="single"
                    spacing={0}
                    variant="outline"
                    className="w-full"
                    disabled={isSubmitting}
                    value={String(field.value)}
                    aria-labelledby="regular-repeats"
                    onValueChange={(value) => {
                      if (!value) return;

                      if (value === '1') {
                        const firstDate = isDateOnly(values.slotFromDate)
                          ? values.slotFromDate
                          : today;
                        form.setValue('pattern', repeatWeekOf(values.pattern, firstDate));
                      }

                      field.onChange(value === '2' ? 2 : 1);
                    }}
                  >
                    <ToggleGroupItem value="1" className="flex-1">
                      Weekly
                    </ToggleGroupItem>
                    <ToggleGroupItem value="2" className="flex-1">
                      Every 2 weeks
                    </ToggleGroupItem>
                  </ToggleGroup>
                </Field>
              )}
            />
            <Field>
              <FieldLabel htmlFor="regular-slot-duration">
                Slot duration <RequiredMark />
              </FieldLabel>
              <NativeSelect
                className="w-full"
                aria-required={true}
                disabled={isSubmitting}
                id="regular-slot-duration"
                aria-invalid={Boolean(errors.slotDurationMinutes)}
                {...form.register('slotDurationMinutes')}
              >
                {[...new Set([...SLOT_DURATIONS, Number(values.slotDurationMinutes)])]
                  .sort((left, right) => left - right)
                  .map((minutes) => (
                    <NativeSelectOption key={minutes} value={String(minutes)}>
                      {minutes} min
                    </NativeSelectOption>
                  ))}
              </NativeSelect>
              <FormError>{errors.slotDurationMinutes?.message}</FormError>
            </Field>
          </div>
          <Controller
            name="pattern"
            control={form.control}
            render={({ field }) => (
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">
                  Hours <RequiredMark />
                </legend>
                <WeekPatternFields
                  rotas={options}
                  pattern={field.value}
                  disabled={isSubmitting}
                  cycleWeeks={values.cycleWeeks}
                  onChange={(pattern) =>
                    form.setValue('pattern', pattern, {
                      shouldDirty: true,
                      shouldValidate: form.formState.isSubmitted,
                    })
                  }
                  fromDate={isDateOnly(values.slotFromDate) ? values.slotFromDate : today}
                />
                <FormError>{errors.pattern?.message ?? errors.pattern?.root?.message}</FormError>
              </fieldset>
            )}
          />
          <div aria-live="polite" className="space-y-3">
            {isReady ? (
              <>
                <div className="bg-muted/50 rounded-lg border p-3">
                  <p className="font-semibold">
                    {changedDays > 0
                      ? `${countOf(changedDays, 'day')} will change`
                      : 'No hours change'}
                  </p>
                  <ul className="text-muted-foreground mt-1 text-sm">
                    <li>Days before {formatDay(values.slotFromDate)} stay as they were.</li>
                    {continuesAfter ? (
                      <li>After {formatDay(values.slotToDate)} the current pattern continues.</li>
                    ) : null}
                    {customDays > 0 ? (
                      <li>
                        {countOf(customDays, 'custom day')} in this period{' '}
                        {customDays === 1 ? 'stays' : 'stay'} in place.
                      </li>
                    ) : null}
                  </ul>
                </div>
                <ScheduleImpact
                  appointmentsNote={booked.note}
                  impact={scheduleImpact({
                    dates,
                    after,
                    period,
                    before: roster,
                    opening: coverOpening,
                    appointments: booked.appointments,
                    doctorIds: [...new Set([...scheduledDoctorIds, doctorId])],
                  })}
                />
              </>
            ) : null}
          </div>
        </form>
      </ScrollArea>
      <SheetFooter className="flex-row border-t p-4">
        <Button
          size="lg"
          type="submit"
          form="regular-schedule-form"
          disabled={isSubmitting || booked.isChecking}
        >
          {isSubmitting
            ? 'Saving...'
            : booked.isChecking
              ? 'Checking Appointments...'
              : 'Save Regular Schedule'}
        </Button>
        <Button size="lg" type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
          Cancel
        </Button>
      </SheetFooter>
    </>
  );
}
