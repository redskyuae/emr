'use client';

import { useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { PiArrowRightLight, PiCalendarXLight, PiClockLight, PiCoffeeLight } from 'react-icons/pi';
import { toast } from 'sonner';

import type { DoctorCustomSchedule } from '@/app/api/lib/modules/doctor-custom-schedule/schemas/doctor-custom-schedule-schema';
import { getApiErrorMessage, getApiErrors } from '@/app/queries/api-error';
import { useSaveDoctorCustomSchedule } from '@/app/queries/doctor-schedules/useSaveDoctorCustomSchedule';
import { useCreateDoctorRota } from '@/app/queries/rota-management/useCreateDoctorRota';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { resolveDoctorDay, type RosterCustomSchedule } from '@/lib/doctor-roster';
import { cn } from '@/lib/utils';

import {
  createCustomScheduleFormSchema,
  findRotaByTimes,
  type CustomScheduleFormValues,
} from '../../_utils/custom-schedule-form';
import {
  datesBetween,
  formatDay,
  formatHours,
  formatPeriod,
  isDateOnly,
  isSamePlan,
  scheduleImpact,
} from '../../_utils/roster-view';
import { sortServerErrors } from '../../_utils/server-errors';
import { PlanPill } from '../plan-pill';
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
import type { RotaOption } from '../week-pattern-fields';

const MAX_PREVIEW_ROWS = 7;
/** Which field an API error is about. Saving other hours can also fail on their new Doctor Rota. */
const ERROR_FIELDS = [
  ['doctorId', /^Doctor (ID|\d+)\b/],
  ['toDate', /^To date\b|^A Custom Schedule can cover\b/],
  ['fromDate', /^From date\b/],
  ['reason', /^Reason\b/],
  ['otherName', /^Doctor rota name\b/i],
  ['otherToTime', /^Doctor rota to time\b/],
  ['otherFromTime', /^Doctor rota (from time|already exists)\b/],
  ['rotaIds', /\bDoctor rotas?\b/],
] as const;
const TYPES = [
  { value: 'HOURS', label: 'Different hours', icon: PiClockLight, className: 'text-primary' },
  { value: 'WEEK_OFF', label: 'Week off', icon: PiCoffeeLight, className: 'text-warning' },
  { value: 'LEAVE', label: 'Leave', icon: PiCalendarXLight, className: 'text-destructive' },
] as const;
const OPTION_CLASS =
  'hover:bg-muted/60 has-data-[state=checked]:border-primary has-data-[state=checked]:bg-accent has-focus-visible:ring-ring/50 cursor-pointer rounded-lg border transition-colors has-focus-visible:ring-3';

type CustomScheduleSheetProps = ScheduleSheetContext & {
  open: boolean;
  rotas: RotaOption[];
  canCreateRota: boolean;
  /** The Custom Schedule being changed, or null for a new one. */
  editing: DoctorCustomSchedule | null;
  /** The day a new Custom Schedule starts from. */
  initial: { doctorId: number | null; date: string };
  onClose: () => void;
  onRemove: (id: number) => void;
  onSaved: (fromDate: string) => void;
};

export function CustomScheduleSheet({ open, ...props }: CustomScheduleSheetProps) {
  return (
    <Sheet open={open} onOpenChange={(next) => (!next ? props.onClose() : undefined)}>
      <SheetContent
        side="right"
        onPointerDownOutside={(event) => event.preventDefault()}
        className="shadow-fluent-64 gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl"
      >
        <CustomScheduleForm {...props} />
      </SheetContent>
    </Sheet>
  );
}

function CustomScheduleForm({
  today,
  rotas,
  roster,
  doctors,
  initial,
  onClose,
  onSaved,
  onRemove,
  coverOpening,
  canCreateRota,
  canSeeAppointments,
  scheduledDoctorIds,
  editing: currentEditing,
}: Omit<CustomScheduleSheetProps, 'open'>) {
  // Kept from when the sheet opened, so its title does not change while it slides away.
  const [editing] = useState(currentEditing);
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const saveMutation = useSaveDoctorCustomSchedule();
  const createRotaMutation = useCreateDoctorRota();

  // Hours already used stay on offer even if their Doctor Rota was switched off since.
  const options = useMemo(() => {
    const byId = new Map(rotas.map((rota) => [rota.id, rota]));

    for (const { rotaId, rotaName, toTime, fromTime } of editing?.rotaDetails ?? []) {
      if (!byId.has(rotaId)) byId.set(rotaId, { id: rotaId, name: rotaName, toTime, fromTime });
    }

    return [...byId.values()].sort(
      (left, right) =>
        left.fromTime.localeCompare(right.fromTime) || left.toTime.localeCompare(right.toTime)
    );
  }, [editing, rotas]);
  const schema = useMemo(() => createCustomScheduleFormSchema(today, options), [options, today]);

  const form = useForm<CustomScheduleFormValues>({
    mode: 'onTouched',
    resolver: zodResolver(schema),
    defaultValues: editing
      ? {
          type: editing.type,
          reason: editing.reason ?? '',
          toDate: editing.toDate,
          doctorId: String(editing.doctorId),
          // Days already worked stay as they are.
          fromDate: editing.fromDate < today ? today : editing.fromDate,
          rotaIds: editing.rotaDetails.map((rota) => rota.rotaId),
          otherName: '',
          otherToTime: '',
          otherFromTime: '',
          hasOtherHours: false,
        }
      : {
          type: 'HOURS',
          reason: '',
          toDate: initial.date,
          doctorId: initial.doctorId === null ? '' : String(initial.doctorId),
          fromDate: initial.date,
          rotaIds: [],
          otherName: '',
          otherToTime: '',
          otherFromTime: '',
          hasOtherHours: false,
        },
  });
  const { errors, isSubmitting } = form.formState;
  const values = useWatch({ control: form.control }) as CustomScheduleFormValues;
  const doctorId = Number(values.doctorId);
  const hasPeriod =
    values.doctorId !== '' &&
    isDateOnly(values.fromDate) &&
    isDateOnly(values.toDate) &&
    values.fromDate >= today &&
    values.toDate >= values.fromDate;
  const dates = hasPeriod ? datesBetween(values.fromDate, values.toDate) : [];
  // The preview needs the hours but not a name for them.
  const isReady =
    hasPeriod &&
    schema.safeParse({ ...values, otherName: values.otherName || 'Other hours' }).success;

  const otherTimes = { fromTime: values.otherFromTime, toTime: values.otherToTime };
  const needsRotaName =
    values.hasOtherHours &&
    Boolean(values.otherFromTime && values.otherToTime) &&
    !findRotaByTimes(options, otherTimes);

  function toDraft(data: CustomScheduleFormValues): RosterCustomSchedule {
    const chosen = options
      .filter((rota) => data.rotaIds.includes(rota.id))
      .map(({ id, name, ...times }) => ({ rotaId: id, rotaName: name, ...times }));

    return {
      type: data.type,
      toDate: data.toDate,
      doctorId: Number(data.doctorId),
      fromDate: data.fromDate,
      rotaDetails: data.hasOtherHours
        ? [
            ...chosen,
            {
              rotaId: 0,
              rotaName: data.otherName,
              toTime: data.otherToTime,
              fromTime: data.otherFromTime,
            },
          ]
        : chosen,
    };
  }

  const after = {
    ...roster,
    customSchedules: [
      ...(isReady ? [toDraft(values)] : []),
      ...roster.customSchedules.filter((custom) => custom.id !== editing?.id),
    ],
  };
  // Changing an existing one can also give some of its old days back to the Regular Schedule.
  const affectedDates = [
    ...new Set([
      ...dates,
      ...(editing && isReady
        ? datesBetween(editing.fromDate < today ? today : editing.fromDate, editing.toDate)
        : []),
    ]),
  ].sort();
  const period = { fromDate: affectedDates[0] ?? '', toDate: affectedDates.at(-1) ?? '' };
  const booked = useBookedAppointments(period, { isReady, canSeeAppointments });

  async function getRotaIds(data: CustomScheduleFormValues) {
    if (!data.hasOtherHours) {
      return data.rotaIds;
    }

    const times = { fromTime: data.otherFromTime, toTime: data.otherToTime };
    const existing = findRotaByTimes(options, times);
    const rotaId = existing
      ? existing.id
      : (await createRotaMutation.mutateAsync({ ...times, name: data.otherName })).data.id;

    return [...new Set([...data.rotaIds, rotaId])];
  }

  const onSubmit = form.handleSubmit(async (data) => {
    setServerErrors([]);

    const plans = datesBetween(data.fromDate, data.toDate).map((date) =>
      resolveDoctorDay({
        date,
        schedules: roster.schedules,
        doctorId: Number(data.doctorId),
        customSchedules: [toDraft(data)],
      })
    );

    if (plans.every(({ plan, regular }) => isSamePlan(plan, regular))) {
      form.setError('root', {
        message: `This matches the Regular Schedule, so there is nothing to change.${
          editing ? ' Remove the Custom Schedule instead.' : ''
        }`,
      });
      return;
    }

    try {
      await saveMutation.mutateAsync({
        id: editing?.id ?? null,
        request: {
          type: data.type,
          toDate: data.toDate,
          reason: data.reason || undefined,
          doctorId: Number(data.doctorId),
          fromDate: data.fromDate,
          rotaIds: data.type === 'HOURS' ? await getRotaIds(data) : undefined,
        },
      });
      const name = doctors.find((doctor) => String(doctor.id) === data.doctorId)?.name;
      toast.success(
        `Custom Schedule saved for ${name}, ${formatPeriod(data.fromDate, data.toDate)}.`
      );
      onSaved(data.fromDate);
    } catch (error) {
      const { general, byField } = sortServerErrors(getApiErrors(error), ERROR_FIELDS);
      setServerErrors(general);
      byField.forEach(({ field, message }) => form.setError(field, { type: 'server', message }));
      toast.error(getApiErrorMessage(error));
    }
  });

  return (
    <>
      <SheetHeader className="border-b p-5 pr-12">
        <SheetTitle className="text-xl">
          {editing ? 'Edit Custom Schedule' : 'Add Custom Schedule'}
        </SheetTitle>
        <SheetDescription>Changes only these dates.</SheetDescription>
      </SheetHeader>
      <ScrollArea className="min-h-0 flex-1">
        <form noValidate id="custom-schedule-form" onSubmit={onSubmit} className="space-y-5 p-5">
          <ServerErrors errors={serverErrors} />
          <DoctorField
            id="custom-doctor"
            doctors={doctors}
            disabled={isSubmitting}
            error={errors.doctorId?.message}
            {...form.register('doctorId')}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <RequiredInputField
              type="date"
              min={today}
              label="From date"
              id="custom-from-date"
              disabled={isSubmitting}
              error={errors.fromDate?.message}
              {...form.register('fromDate', {
                // One day is the usual change, so the end date follows a later start.
                onChange: (event) => {
                  if (event.target.value > form.getValues('toDate')) {
                    form.setValue('toDate', event.target.value, { shouldValidate: true });
                  }
                },
              })}
            />
            <RequiredInputField
              type="date"
              min={values.fromDate || today}
              label="To date"
              id="custom-to-date"
              disabled={isSubmitting}
              error={errors.toDate?.message}
              {...form.register('toDate')}
            />
          </div>
          <Controller
            name="type"
            control={form.control}
            render={({ field }) => (
              <fieldset className="space-y-2">
                <legend id="custom-type" className="text-sm font-medium">
                  What changes? <RequiredMark />
                </legend>
                <RadioGroup
                  value={field.value}
                  disabled={isSubmitting}
                  onValueChange={field.onChange}
                  aria-labelledby="custom-type"
                  className="grid-cols-3"
                >
                  {TYPES.map(({ value, label, icon: Icon, className }) => (
                    <label
                      key={value}
                      className={cn(
                        OPTION_CLASS,
                        'relative flex flex-col items-center gap-1.5 px-2 py-3 text-center text-sm font-medium'
                      )}
                    >
                      <RadioGroupItem value={value} className="absolute opacity-0" />
                      <Icon aria-hidden="true" className={cn('size-5', className)} />
                      {label}
                    </label>
                  ))}
                </RadioGroup>
              </fieldset>
            )}
          />
          {values.type === 'HOURS' ? (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">
                Hours <RequiredMark />
              </legend>
              <p className="text-muted-foreground text-sm">
                Choose more than one for a split shift.
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <Controller
                  name="rotaIds"
                  control={form.control}
                  render={({ field }) => (
                    <>
                      {options.map((rota) => (
                        <HoursOption
                          key={rota.id}
                          title={rota.name}
                          disabled={isSubmitting}
                          detail={formatHours(rota)}
                          checked={field.value.includes(rota.id)}
                          onCheckedChange={(checked) => {
                            field.onChange(
                              checked
                                ? [...field.value, rota.id]
                                : field.value.filter((id) => id !== rota.id)
                            );
                            if (form.formState.isSubmitted) void form.trigger('rotaIds');
                          }}
                        />
                      ))}
                    </>
                  )}
                />
                {canCreateRota ? (
                  <Controller
                    name="hasOtherHours"
                    control={form.control}
                    render={({ field }) => (
                      <HoursOption
                        title="Other hours"
                        checked={field.value}
                        disabled={isSubmitting}
                        detail="Set your own times"
                        onCheckedChange={(checked) => {
                          field.onChange(checked);
                          if (form.formState.isSubmitted) void form.trigger('rotaIds');
                        }}
                      />
                    )}
                  />
                ) : null}
              </div>
              <FormError>{errors.rotaIds?.message}</FormError>
              {values.hasOtherHours ? (
                <div className="grid gap-4 pt-2 sm:grid-cols-2">
                  <RequiredInputField
                    type="time"
                    label="Start time"
                    id="custom-other-from"
                    disabled={isSubmitting}
                    error={errors.otherFromTime?.message}
                    {...form.register('otherFromTime')}
                  />
                  <RequiredInputField
                    type="time"
                    label="End time"
                    id="custom-other-to"
                    disabled={isSubmitting}
                    error={errors.otherToTime?.message}
                    {...form.register('otherToTime')}
                  />
                  {needsRotaName ? (
                    <div className="space-y-1.5 sm:col-span-2">
                      <RequiredInputField
                        maxLength={100}
                        id="custom-other-name"
                        disabled={isSubmitting}
                        label="Name for these hours"
                        placeholder="Short Day"
                        error={errors.otherName?.message}
                        {...form.register('otherName')}
                      />
                      <p className="text-muted-foreground text-xs">
                        Saved as a Doctor Rota, so you can choose these hours again.
                      </p>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </fieldset>
          ) : null}
          <Field>
            <FieldLabel htmlFor="custom-reason">Reason</FieldLabel>
            <Input
              maxLength={100}
              id="custom-reason"
              disabled={isSubmitting}
              placeholder="Swapped with another Doctor"
              aria-invalid={Boolean(errors.reason)}
              {...form.register('reason')}
            />
            <FormError>{errors.reason?.message}</FormError>
          </Field>
          <div aria-live="polite" className="space-y-3">
            {hasPeriod ? (
              <div className="bg-muted/50 rounded-lg border p-3">
                <p className="font-semibold">
                  {isReady ? 'Preview' : 'Regular Schedule on these dates'}
                </p>
                <ul className="mt-2 space-y-2">
                  {dates.slice(0, MAX_PREVIEW_ROWS).map((date) => {
                    const { plan, regular } = resolveDoctorDay({ ...after, doctorId, date });

                    return (
                      <li key={date} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-muted-foreground w-24 text-sm">
                          {formatDay(date)}
                        </span>
                        <PlanPill plan={regular} />
                        {isReady ? (
                          <>
                            <PiArrowRightLight
                              aria-hidden="true"
                              className="text-muted-foreground size-4"
                            />
                            <span className="sr-only">becomes</span>
                            <PlanPill plan={plan} />
                          </>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
                {dates.length > MAX_PREVIEW_ROWS ? (
                  <p className="text-muted-foreground mt-2 text-xs">
                    and {dates.length - MAX_PREVIEW_ROWS} more days
                  </p>
                ) : null}
              </div>
            ) : null}
            {isReady ? (
              <ScheduleImpact
                appointmentsNote={booked.note}
                impact={scheduleImpact({
                  after,
                  period,
                  before: roster,
                  dates: affectedDates,
                  opening: coverOpening,
                  doctorIds: scheduledDoctorIds,
                  appointments: booked.appointments,
                })}
              />
            ) : null}
          </div>
          {errors.root ? (
            <p role="alert" className="text-destructive text-sm">
              {errors.root.message}
            </p>
          ) : null}
        </form>
      </ScrollArea>
      <SheetFooter className="flex-row flex-wrap border-t p-4">
        <Button
          size="lg"
          type="submit"
          form="custom-schedule-form"
          disabled={isSubmitting || booked.isChecking}
        >
          {isSubmitting
            ? 'Saving...'
            : booked.isChecking
              ? 'Checking Appointments...'
              : editing
                ? 'Save changes'
                : 'Save Custom Schedule'}
        </Button>
        <Button size="lg" type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
          Cancel
        </Button>
        {editing ? (
          <Button
            size="lg"
            type="button"
            variant="destructive"
            className="ml-auto"
            disabled={isSubmitting}
            onClick={() => onRemove(editing.id)}
          >
            Remove
          </Button>
        ) : null}
      </SheetFooter>
    </>
  );
}

function HoursOption({
  title,
  detail,
  checked,
  disabled,
  onCheckedChange,
}: {
  title: string;
  detail: string;
  checked: boolean;
  disabled: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <label className={cn(OPTION_CLASS, 'flex min-h-13 items-center gap-3 px-3 py-2')}>
      <Checkbox
        checked={checked}
        disabled={disabled}
        onCheckedChange={(next) => onCheckedChange(next === true)}
      />
      <span className="min-w-0">
        <span className="block text-sm font-medium break-words">{title}</span>
        <span className="text-muted-foreground block text-xs">{detail}</span>
      </span>
    </label>
  );
}
