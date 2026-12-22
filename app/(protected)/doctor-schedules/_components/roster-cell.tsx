import type { ComponentProps } from 'react';
import { PiCalendarXLight, PiCoffeeLight } from 'react-icons/pi';

import type { DoctorDay } from '@/lib/doctor-roster';
import { minutesOfTime } from '@/lib/doctor-roster';
import { cn } from '@/lib/utils';

import {
  barSlice,
  countOf,
  formatClock,
  formatDate,
  formatTime,
  planLabel,
  planRanges,
  planTone,
  type TimeRange,
} from '../_utils/roster-view';
import { DAY_TONES } from './day-tone';

type RosterCellProps = {
  day: DoctorDay;
  date: string;
  isPast: boolean;
  /** `block` is the roster's tile; `line` is one row of the month list. */
  layout: 'block' | 'line';
  opening: TimeRange;
  moveCount: number;
  doctorName: string;
  /** Absent when the day cannot be changed: it has passed, or the user may not change it. */
  onSelect?: () => void;
};

export function RosterCell({
  day,
  date,
  layout,
  isPast,
  opening,
  onSelect,
  moveCount,
  doctorName,
}: RosterCellProps) {
  const { plan, custom, regular } = day;
  const isBlock = layout === 'block';
  const tone = DAY_TONES[planTone(plan)];
  const label = [
    `${doctorName}, ${formatDate(date, { weekday: 'long', day: 'numeric', month: 'long' })}: ${planLabel(plan)}`,
    custom ? `custom, regular is ${planLabel(regular)}` : null,
    moveCount > 0 ? `${countOf(moveCount, 'Appointment')} to reschedule` : null,
  ]
    .filter(Boolean)
    .join(', ');
  const className = cn(
    'relative w-full rounded-lg border text-left',
    isBlock
      ? 'flex h-21 flex-col justify-center px-1.5 text-xs'
      : 'flex min-h-10 items-center gap-2 px-2.5 py-1.5 text-sm sm:px-3',
    isBlock && plan.kind !== 'HOURS' && 'items-center gap-1 text-center',
    isPast ? 'text-muted-foreground' : cn(tone.surface, tone.text),
    custom && !isPast && 'border-primary ring-primary border-solid ring-1',
    onSelect &&
      cn(
        'focus-visible:ring-ring/50 cursor-pointer transition-colors outline-none focus-visible:ring-3',
        tone.hover
      )
  );
  const content = (
    <>
      {isBlock ? (
        <BlockContent day={day} opening={opening} isPast={isPast} />
      ) : (
        <>
          <span
            className={cn(
              'hidden size-2 shrink-0 rounded-full sm:block',
              isPast ? 'bg-muted-foreground/40' : tone.solid
            )}
          />
          <span className="min-w-0 tabular-nums">{planLabel(plan)}</span>
        </>
      )}
      {custom || moveCount > 0 ? (
        <span className={cn(!isBlock && 'ml-auto flex shrink-0 flex-wrap justify-end gap-1')}>
          {custom ? (
            <Flag
              isBlock={isBlock}
              className={cn('bg-primary text-primary-foreground', isBlock && '-top-2.5')}
            >
              Custom
            </Flag>
          ) : null}
          {moveCount > 0 ? (
            <Flag
              isBlock={isBlock}
              className={cn('bg-destructive text-card', isBlock && '-bottom-2.5')}
            >
              {moveCount} to move
            </Flag>
          ) : null}
        </span>
      ) : null}
    </>
  );

  return onSelect ? (
    <button type="button" aria-label={label} onClick={onSelect} className={className}>
      {content}
    </button>
  ) : (
    <div className={className}>
      <span className="sr-only">{label}</span>
      <span aria-hidden="true" className="contents">
        {content}
      </span>
    </div>
  );
}

function Flag({ isBlock, className, children }: ComponentProps<'span'> & { isBlock: boolean }) {
  return (
    <span
      className={cn(
        'rounded-full px-1.5 text-[11px] leading-4 font-semibold whitespace-nowrap',
        isBlock && 'absolute left-1/2 -translate-x-1/2',
        className
      )}
    >
      {children}
    </span>
  );
}

function BlockContent({
  day: { plan },
  opening,
  isPast,
}: {
  day: DoctorDay;
  opening: TimeRange;
  isPast: boolean;
}) {
  if (plan.kind === 'UNSCHEDULED') {
    return <span>–</span>;
  }

  if (plan.kind !== 'HOURS') {
    const Icon = plan.kind === 'LEAVE' ? PiCalendarXLight : PiCoffeeLight;

    return (
      <>
        <Icon className="size-4.5" />
        <span className="font-medium">{planLabel(plan)}</span>
      </>
    );
  }

  const tone = DAY_TONES[planTone(plan)];
  const end = Math.max(...plan.shifts.map((shift) => minutesOfTime(shift.toTime)));

  return (
    <>
      <span className={cn('text-sm whitespace-nowrap', !isPast && 'font-semibold')}>
        {formatTime(plan.shifts[0].fromTime)}
      </span>
      <span className="text-muted-foreground whitespace-nowrap">to {formatClock(end)}</span>
      {plan.shifts.length > 1 ? (
        <span className="text-muted-foreground whitespace-nowrap">{plan.shifts.length} shifts</span>
      ) : null}
      <span
        className={cn(
          'relative mt-1.5 block h-1.5 w-full overflow-hidden rounded-full',
          isPast ? 'bg-muted' : tone.track
        )}
      >
        {planRanges(plan).map((range) => (
          <span
            key={range.from}
            style={barSlice(range, opening)}
            className={cn('absolute inset-y-0 rounded-full', isPast ? 'bg-input' : tone.solid)}
          />
        ))}
      </span>
    </>
  );
}
