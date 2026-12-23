'use client';

import {
  PiCalendarBlankDuotone,
  PiCalendarXDuotone,
  PiClockDuotone,
  PiCoffeeDuotone,
} from 'react-icons/pi';

import type { Doctor } from '@/app/api/lib/modules/doctor/schemas/doctor-schema';
import { getApiErrorMessage } from '@/app/queries/api-error';
import { useDoctorSlotsQuery } from '@/app/queries/appointments/useDoctorSlots';
import { EmptyState } from '@/components/app/empty-state';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { addDays, minutesOfTime, type DoctorDay } from '@/lib/doctor-roster';
import { cn } from '@/lib/utils';

import { countOf, formatDay, formatTime, isDateOnly, planLabel } from '../_utils/roster-view';
import { PlanPill } from './plan-pill';

const LOOK_AHEAD_DAYS = 60;
const PARTS_OF_DAY = [
  { name: 'Morning', from: 0, to: 12 * 60 },
  { name: 'Afternoon', from: 12 * 60, to: 17 * 60 },
  { name: 'Evening', from: 17 * 60, to: 24 * 60 },
];

type BookingPreviewProps = {
  date: string;
  today: string;
  doctors: Doctor[];
  doctor: Doctor | undefined;
  onDateChange: (date: string) => void;
  onDoctorChange: (doctorId: number) => void;
  getDay: (doctorId: number, date: string) => DoctorDay;
};

export function BookingPreview({
  date,
  today,
  getDay,
  doctor,
  doctors,
  onDateChange,
  onDoctorChange,
}: BookingPreviewProps) {
  return (
    <Card className="gap-0 py-0 md:grid md:grid-cols-[17rem_minmax(0,1fr)]">
      <div className="space-y-4 p-5 max-md:border-b md:border-r">
        <div>
          <h2 className="text-base font-semibold tracking-tight">What reception sees</h2>
          <p className="text-muted-foreground">
            Slots follow the Custom Schedule when there is one.
          </p>
        </div>
        <Field>
          <FieldLabel htmlFor="preview-doctor">Doctor</FieldLabel>
          <NativeSelect
            id="preview-doctor"
            className="w-full"
            value={doctor ? String(doctor.id) : ''}
            onChange={(event) => onDoctorChange(Number(event.target.value))}
          >
            {doctors.map((option) => (
              <NativeSelectOption key={option.id} value={String(option.id)}>
                {option.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field>
          <FieldLabel htmlFor="preview-date">Date</FieldLabel>
          <Input
            type="date"
            min={today}
            value={date}
            id="preview-date"
            onChange={(event) => onDateChange(event.target.value)}
          />
        </Field>
      </div>
      <div className="p-5">
        {!doctor || !isDateOnly(date) || date < today ? (
          <EmptyState
            size="md"
            tone="neutral"
            icon={PiCalendarBlankDuotone}
            title={isDateOnly(date) && date < today ? 'That date has passed' : 'Choose a date'}
            description="Choose today or a later date to see the slots on offer."
          />
        ) : (
          <DayPreview
            date={date}
            doctor={doctor}
            day={getDay(doctor.id, date)}
            nextDate={Array.from({ length: LOOK_AHEAD_DAYS }, (_, index) =>
              addDays(date, index + 1)
            ).find((candidate) => getDay(doctor.id, candidate).plan.kind === 'HOURS')}
            getDay={getDay}
            onDateChange={onDateChange}
          />
        )}
      </div>
    </Card>
  );
}

const DAY_OFF = {
  LEAVE: { icon: PiCalendarXDuotone, text: 'is on Leave' },
  WEEK_OFF: { icon: PiCoffeeDuotone, text: 'is on Week off' },
  UNSCHEDULED: { icon: PiCalendarBlankDuotone, text: 'has no schedule' },
};

function DayPreview({
  day,
  date,
  doctor,
  getDay,
  nextDate,
  onDateChange,
}: Pick<BookingPreviewProps, 'date' | 'getDay' | 'onDateChange'> & {
  day: DoctorDay;
  doctor: Doctor;
  nextDate: string | undefined;
}) {
  const isWorking = day.plan.kind === 'HOURS';
  const slotsQuery = useDoctorSlotsQuery(
    { doctorId: doctor.id, slotDate: date },
    { enabled: isWorking }
  );

  if (day.plan.kind !== 'HOURS') {
    const { icon, text } = DAY_OFF[day.plan.kind];

    return (
      <EmptyState
        size="md"
        tone="teal"
        icon={icon}
        title={`${doctor.name} ${text}`}
        description={
          nextDate
            ? `Next available ${formatDay(nextDate)}, ${planLabel(getDay(doctor.id, nextDate).plan)}`
            : `Nothing is scheduled in the next ${LOOK_AHEAD_DAYS} days.`
        }
        actions={
          nextDate ? (
            <Button variant="outline" onClick={() => onDateChange(nextDate)}>
              See {formatDay(nextDate)}
            </Button>
          ) : null
        }
      />
    );
  }

  if (slotsQuery.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Could not load slots</AlertTitle>
        <AlertDescription>{getApiErrorMessage(slotsQuery.error)}</AlertDescription>
      </Alert>
    );
  }

  const slots = (slotsQuery.data ?? []).flatMap((rota) => rota.slots);
  const freeCount = slots.filter((slot) => slot.status === 'Available').length;

  return (
    <div className="space-y-5" aria-busy={slotsQuery.isLoading}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-semibold tracking-tight">{formatDay(date)}</h2>
        <PlanPill plan={day.plan} />
        {day.custom ? (
          <span className="bg-primary text-primary-foreground rounded-full px-1.5 text-[11px] leading-4 font-semibold">
            Custom
          </span>
        ) : null}
        <span className="text-muted-foreground sm:ml-auto">
          {countOf(freeCount, 'slot')} free, {day.plan.shifts[0].slotDurationMinutes} min each
        </span>
      </div>
      {slotsQuery.isLoading ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(5.75rem,1fr))] gap-2">
          {Array.from({ length: 12 }, (_, index) => (
            <Skeleton key={index} className="h-9 rounded-lg" />
          ))}
        </div>
      ) : slots.length === 0 ? (
        <EmptyState
          size="md"
          tone="teal"
          icon={PiClockDuotone}
          title="No slots left"
          description="Every slot on this date has passed."
        />
      ) : (
        PARTS_OF_DAY.map(({ name, from, to }) => {
          const inPart = slots.filter((slot) => {
            const start = minutesOfTime(slot.time);
            return start >= from && start < to;
          });

          return inPart.length === 0 ? null : (
            <section key={name} aria-label={name}>
              <h3 className="text-muted-foreground text-sm font-semibold">{name}</h3>
              <ul className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(5.75rem,1fr))] gap-2">
                {inPart.map((slot) => (
                  <li
                    key={slot.time}
                    className={cn(
                      'rounded-lg border py-2 text-center text-sm font-medium tabular-nums',
                      slot.status === 'Booked' &&
                        'bg-muted text-muted-foreground border-transparent font-normal line-through'
                    )}
                  >
                    {formatTime(slot.time)}
                    {slot.status === 'Booked' ? <span className="sr-only"> booked</span> : null}
                  </li>
                ))}
              </ul>
            </section>
          );
        })
      )}
    </div>
  );
}
