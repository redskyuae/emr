'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { IconType } from 'react-icons';
import {
  CiCalendar,
  CiCircleCheck,
  CiCircleRemove,
  CiClock2,
  CiLogin,
  CiPhone,
  CiTimer,
  CiUser,
} from 'react-icons/ci';
import {
  PiCalendarBlankDuotone,
  PiMagnifyingGlassDuotone,
  PiNoteLight,
  PiPlusLight,
  PiUsersThreeLight,
} from 'react-icons/pi';

import {
  appointmentServiceLabel,
  appointmentTimeRange,
  formatBookingTime,
  formatClockTime,
  formatDuration,
  patientFullName,
} from '@/app/api/lib/modules/appointment/appointment-schedule-time';
import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';
import { EmptyState } from '@/components/app/empty-state';
import { SkeletonCrossfade } from '@/components/app/skeleton-crossfade';
import { StatCard, StatCardSkeleton } from '@/components/app/stat-card';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { minutesOfDay, todayDisplayDate } from '../_utils/appointment-date';
import {
  DAY_ROW_MINUTES,
  buildTherapistDayBoard,
  dayRowStarts,
  gridScrollStart,
  nowOnGrid,
  type TherapistDayColumn,
} from '../_utils/therapist-day-board';

// One 15-minute row: tall enough for a name and a time, so a 30-minute session shows its
// Patient, time, Procedure and phone without opening it.
const ROW_HEIGHT_REM = 2.5;
const TIME_COLUMN_REM = 5.5;
// Every Therapist column has this one width; more Therapists than fit scroll sideways.
const THERAPIST_COLUMN_REM = 14;
// How often the current-time line moves.
const NOW_TICK_MS = 30_000;

type StatusCategory = Appointment['appointmentStatus']['category'];

// Tinted, never solid (DESIGN.md): the status name and its icon always travel with the colour. The
// tint is laid over an opaque card fill so the grid's row lines do not show through a booking.
const STATUS_STYLE: Record<StatusCategory, { block: string; icon: IconType; text: string }> = {
  scheduled: {
    icon: CiClock2,
    text: 'text-warning',
    block:
      'border-warning/40 border-l-warning bg-card bg-linear-to-r from-warning/10 to-warning/10',
  },
  confirmed: {
    icon: CiCircleCheck,
    text: 'text-success',
    block:
      'border-success/40 border-l-success bg-card bg-linear-to-r from-success/10 to-success/10',
  },
  checked_in: {
    icon: CiLogin,
    text: 'text-primary',
    block:
      'border-primary/40 border-l-primary bg-card bg-linear-to-r from-primary/10 to-primary/10',
  },
  completed: {
    icon: CiCircleCheck,
    text: 'text-muted-foreground',
    block: 'border-border border-l-muted-foreground bg-muted',
  },
  cancelled: {
    icon: CiCircleRemove,
    text: 'text-destructive',
    block:
      'border-destructive/40 border-l-destructive bg-card bg-linear-to-r from-destructive/10 to-destructive/10',
  },
  no_show: {
    icon: CiCircleRemove,
    text: 'text-destructive',
    block:
      'border-destructive/40 border-l-destructive bg-card bg-linear-to-r from-destructive/10 to-destructive/10',
  },
};

const LEGEND: Array<{ category: StatusCategory; label: string }> = [
  { category: 'scheduled', label: 'Scheduled' },
  { category: 'confirmed', label: 'Confirmed' },
  { category: 'checked_in', label: 'Checked In' },
  { category: 'completed', label: 'Completed' },
  { category: 'no_show', label: 'No Show' },
];

function rem(value: number) {
  return `${value}rem`;
}

type TenantClock = { date: string; minutes: number };

/** The Tenant's calendar date (`DD-MM-YYYY`) and minutes since midnight, read now. */
function readTenantClock(timeZone: string): TenantClock {
  const now = new Date();

  return { date: todayDisplayDate(now, timeZone), minutes: minutesOfDay(now, timeZone) };
}

/**
 * The Tenant clock, read again on every tick. The date travels with the time, so the board sees
 * Tenant midnight itself: yesterday stops being today, and the next day starts being it.
 */
function useTenantClock(timeZone: string) {
  const [clock, setClock] = useState(() => readTenantClock(timeZone));

  useEffect(() => {
    const tick = () =>
      setClock((previous) => {
        const next = readTenantClock(timeZone);

        return next.date === previous.date && next.minutes === previous.minutes ? previous : next;
      });
    tick();
    const timer = window.setInterval(tick, NOW_TICK_MS);

    return () => window.clearInterval(timer);
  }, [timeZone]);

  return clock;
}

/** The current time on the grid of the day `dateKey`, or null when that day is not today. */
function nowOnDay(clock: TenantClock, dateKey: string, dayStart: number, dayEnd: number) {
  return nowOnGrid(clock.date === dateKey ? clock.minutes : null, dayStart, dayEnd);
}

function gridOffset(minutes: number, dayStart: number) {
  return ((minutes - dayStart) / DAY_ROW_MINUTES) * ROW_HEIGHT_REM;
}

function StatusLabel({ appointment, className }: { appointment: Appointment; className?: string }) {
  const style = STATUS_STYLE[appointment.appointmentStatus.category];
  const Icon = style.icon;

  return (
    <span className={cn('inline-flex items-center gap-1 font-medium', style.text, className)}>
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      {appointment.appointmentStatus.name}
    </span>
  );
}

/** Tells the Therapist to open the booking and read its Notes for Therapist. */
function NotesMarker({ appointment }: { appointment: Appointment }) {
  return appointment.notesForTherapist ? (
    <span className="text-foreground inline-flex items-center gap-1 font-medium">
      <PiNoteLight className="size-3.5 shrink-0" aria-hidden="true" />
      Notes
    </span>
  ) : null;
}

function appointmentSummary(appointment: Appointment) {
  const range = appointmentTimeRange(appointment);
  const time = range ? formatBookingTime(range.startMinutes, range.endMinutes) : 'No time';

  return `${time}, ${patientFullName(appointment)}, ${appointmentServiceLabel(appointment)}, ${appointment.appointmentStatus.name}${appointment.notesForTherapist ? ', has Notes for Therapist' : ''}`;
}

function ScheduleBlock({
  item,
  dayStart,
  onOpen,
}: {
  item: TherapistDayColumn['appointments'][number];
  dayStart: number;
  onOpen: (appointment: Appointment) => void;
}) {
  const { appointment, startMinutes, endMinutes, blockEndMinutes, lane, laneCount } = item;
  const rows = (blockEndMinutes - startMinutes) / DAY_ROW_MINUTES;
  const compact = rows <= 1;
  const style: CSSProperties = {
    top: rem(gridOffset(startMinutes, dayStart)),
    height: rem(rows * ROW_HEIGHT_REM),
    left: `calc(${(lane / laneCount) * 100}% + 0.25rem)`,
    width: `calc(${100 / laneCount}% - 0.5rem)`,
  };

  return (
    <button
      type="button"
      style={style}
      onClick={() => onOpen(appointment)}
      aria-label={`${appointmentSummary(appointment)}. Open Appointment details`}
      className={cn(
        'focus-visible:ring-ring/50 absolute flex flex-col overflow-hidden rounded-md border border-l-4 px-2 text-left text-xs leading-snug transition-shadow outline-none hover:shadow-sm focus-visible:ring-3',
        compact && 'justify-center py-0.5 leading-tight',
        // Tight enough that a 30-minute booking still shows its Treatment.
        !compact && (rows <= 2 ? 'py-1' : 'gap-1 py-1.5'),
        STATUS_STYLE[appointment.appointmentStatus.category].block
      )}
    >
      {/* The status name and icon sit high on every booking, so even a 15-minute one shows its
          status in words, not by colour alone (DESIGN.md). */}
      {compact ? (
        <>
          <span className="truncate">
            <span className="font-semibold">{patientFullName(appointment)}</span>
            <span className="text-muted-foreground tabular-nums">
              {' · '}
              {formatClockTime(startMinutes)}
            </span>
          </span>
          <span className="flex items-center gap-x-2">
            <StatusLabel appointment={appointment} className="truncate" />
            <NotesMarker appointment={appointment} />
          </span>
        </>
      ) : (
        <>
          <span
            className={cn(
              'text-foreground shrink-0 text-sm font-semibold',
              rows <= 2 ? 'truncate' : 'line-clamp-2'
            )}
          >
            {patientFullName(appointment)}
          </span>
          <span className="flex flex-wrap items-center gap-x-2">
            <span className="text-muted-foreground font-medium tabular-nums">
              {formatBookingTime(startMinutes, endMinutes)}
            </span>
            <StatusLabel appointment={appointment} />
            <NotesMarker appointment={appointment} />
          </span>
          {/* Set apart from the Patient's name and time above it. */}
          <span className={rows <= 2 ? 'shrink-0 truncate' : 'mt-1 line-clamp-2'}>
            {appointmentServiceLabel(appointment)}
          </span>
          {rows >= 3 ? (
            <span className="text-muted-foreground inline-flex items-center gap-1 tabular-nums">
              <CiPhone className="size-3.5 shrink-0" aria-hidden="true" />
              {appointment.patient.phone}
            </span>
          ) : null}
        </>
      )}
    </button>
  );
}

function columnTitle(column: TherapistDayColumn) {
  return column.therapist?.name ?? 'No Therapist';
}

function columnSummary(column: TherapistDayColumn) {
  const count = column.appointments.length;

  return `${count} ${count === 1 ? 'Appointment' : 'Appointments'} · ${formatDuration(column.bookedMinutes)}`;
}

function ScheduleGrid({
  columns,
  dayStart,
  dayEnd,
  nowMinutes,
  firstStart,
  scrollKey,
  timeZone,
  onOpen,
}: {
  columns: TherapistDayColumn[];
  dayStart: number;
  dayEnd: number;
  /** The current time when it is on the grid, drawn as a line across every column. */
  nowMinutes: number | null;
  /** The day's first booking, where any day but today opens. */
  firstStart: number | null;
  /** The day on show (`DD-MM-YYYY`): the grid scrolls into place once for each new day. */
  scrollKey: string;
  /** The Tenant's time zone, which "now" is read in. */
  timeZone: string;
  onOpen: (appointment: Appointment) => void;
}) {
  const rowStarts = dayRowStarts(dayStart, dayEnd);
  const bodyHeight = rem(rowStarts.length * ROW_HEIGHT_REM);
  const regionRef = useRef<HTMLDivElement>(null);
  const scrolledKey = useRef<string | null>(null);
  const nowTop = nowMinutes === null ? null : rem(gridOffset(nowMinutes, dayStart));

  // Opens each day at its first booking (or now, today) rather than on empty early rows. Only once
  // per day, so a background refresh never moves the grid under the user.
  useEffect(() => {
    const region = regionRef.current;
    if (!region) return;

    const position = () => {
      // Below `lg` the grid is hidden and has no box to scroll: wait until it is shown.
      if (scrolledKey.current === scrollKey || region.clientHeight === 0) return;

      scrolledKey.current = scrollKey;
      // Read the clock now rather than take the last tick's, so today opens at the current time.
      const now = nowOnDay(readTenantClock(timeZone), scrollKey, dayStart, dayEnd);
      const remPx = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      region.scrollTop =
        gridOffset(gridScrollStart({ dayStart, firstStart }, now), dayStart) * remPx;
    };

    position();
    if (typeof ResizeObserver === 'undefined') return;

    // Fires when a hidden grid is shown, for example when the window widens past `lg`.
    const observer = new ResizeObserver(position);
    observer.observe(region);

    return () => observer.disconnect();
  }, [scrollKey, timeZone, dayStart, dayEnd, firstStart]);
  const gridStyle: CSSProperties = {
    gridTemplateColumns: `${rem(TIME_COLUMN_REM)} repeat(${columns.length}, ${rem(THERAPIST_COLUMN_REM)})`,
    width: rem(TIME_COLUMN_REM + columns.length * THERAPIST_COLUMN_REM),
  };

  return (
    // Scrolls in both directions inside itself, so the Therapist names and the times stay pinned
    // while the day moves under them.
    <div
      ref={regionRef}
      role="region"
      tabIndex={0}
      aria-label="Therapist Day View grid"
      className="bg-card focus-visible:ring-ring/50 max-h-[75vh] overflow-auto rounded-xl border outline-none focus-visible:ring-3"
    >
      <div className="grid" style={gridStyle}>
        <div className="bg-muted text-muted-foreground sticky top-0 left-0 z-30 flex items-end border-r border-b px-3 py-3 text-xs font-medium uppercase">
          Time
        </div>
        {columns.map((column) => (
          <div key={column.key} className="bg-muted sticky top-0 z-20 border-r border-b px-3 py-3">
            <p
              className="font-heading line-clamp-2 text-sm font-semibold break-words"
              title={columnTitle(column)}
            >
              {columnTitle(column)}
            </p>
            <p className="text-muted-foreground text-xs tabular-nums">{columnSummary(column)}</p>
            <p className="text-muted-foreground text-xs tabular-nums">
              {formatBookingTime(column.firstStart, column.lastEnd)}
            </p>
          </div>
        ))}

        <div className="bg-card sticky left-0 z-10 border-r" style={{ height: bodyHeight }}>
          {rowStarts.map((minutes) => (
            <div
              key={minutes}
              style={{ height: rem(ROW_HEIGHT_REM) }}
              className={cn(
                'border-b px-3 pt-1 text-xs tabular-nums',
                minutes % 60 === 0
                  ? 'text-foreground font-semibold'
                  : 'text-muted-foreground border-dashed'
              )}
            >
              {/* Hours and half hours only; the quarter rows keep their line without a label. */}
              {minutes % 30 === 0 ? formatClockTime(minutes) : null}
            </div>
          ))}
          {nowTop !== null && nowMinutes !== null ? (
            <span
              style={{ top: nowTop }}
              className="bg-primary text-primary-foreground absolute right-1.5 -translate-y-1/2 rounded-full px-1.5 py-0.5 text-[0.6875rem] leading-none font-semibold tabular-nums"
            >
              <span className="sr-only">Now, </span>
              {formatClockTime(nowMinutes)}
            </span>
          ) : null}
        </div>

        {columns.map((column) => (
          <div
            key={column.key}
            role="group"
            aria-label={`${columnTitle(column)}: ${columnSummary(column)}`}
            className="relative border-r"
            style={{ height: bodyHeight }}
          >
            {rowStarts.map((minutes) => (
              <div
                key={minutes}
                aria-hidden="true"
                style={{ height: rem(ROW_HEIGHT_REM) }}
                className={cn('border-b', minutes % 60 !== 0 && 'border-dashed')}
              />
            ))}
            {column.appointments.map((item) => (
              <ScheduleBlock
                key={item.appointment.id}
                item={item}
                dayStart={dayStart}
                onOpen={onOpen}
              />
            ))}
            {nowTop !== null ? (
              // Above the bookings, below the pinned time column and Therapist names.
              <div
                aria-hidden="true"
                style={{ top: nowTop }}
                className="bg-primary pointer-events-none absolute inset-x-0 z-5 h-0.5 -translate-y-1/2"
              />
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

function AgendaItem({
  appointment,
  onOpen,
}: {
  appointment: Appointment;
  onOpen: (appointment: Appointment) => void;
}) {
  const range = appointmentTimeRange(appointment);

  return (
    <li
      className={cn(
        'rounded-lg border border-l-4 p-3',
        STATUS_STYLE[appointment.appointmentStatus.category].block
      )}
    >
      <button
        type="button"
        onClick={() => onOpen(appointment)}
        aria-label={`${appointmentSummary(appointment)}. Open Appointment details`}
        className="focus-visible:ring-ring/50 flex w-full flex-col gap-0.5 rounded-sm text-left outline-none focus-visible:ring-3"
      >
        <span className="text-sm font-semibold tabular-nums">
          {range ? formatBookingTime(range.startMinutes, range.endMinutes) : 'No time recorded'}
        </span>
        <span className="text-foreground font-medium">{patientFullName(appointment)}</span>
        <span className="mt-1 text-sm">{appointmentServiceLabel(appointment)}</span>
        <span className="text-muted-foreground font-mono text-xs">
          MRN {appointment.patient.mrn}
        </span>
      </button>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <a
          href={`tel:${appointment.patient.phone}`}
          className="text-primary inline-flex items-center gap-1 hover:underline"
          aria-label={`Call ${patientFullName(appointment)} at ${appointment.patient.phone}`}
        >
          <CiPhone className="size-3.5" aria-hidden="true" />
          {appointment.patient.phone}
        </a>
        <span className="flex items-center gap-2">
          <NotesMarker appointment={appointment} />
          <StatusLabel appointment={appointment} />
        </span>
      </div>
    </li>
  );
}

function ScheduleAgenda({
  columns,
  onOpen,
}: {
  columns: TherapistDayColumn[];
  onOpen: (appointment: Appointment) => void;
}) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {columns.map((column) => (
        <Card key={column.key} className="gap-3">
          <CardHeader>
            <CardTitle className="text-base">{columnTitle(column)}</CardTitle>
            <p className="text-muted-foreground text-xs tabular-nums">
              {columnSummary(column)} · {formatBookingTime(column.firstStart, column.lastEnd)}
            </p>
          </CardHeader>
          <CardContent>
            <ol className="space-y-2" aria-label={`${columnTitle(column)} Appointments`}>
              {column.appointments.map(({ appointment }) => (
                <AgendaItem key={appointment.id} appointment={appointment} onOpen={onOpen} />
              ))}
            </ol>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function ScheduleLegend() {
  return (
    <ul
      aria-label="Appointment status colours"
      className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-2 px-1 text-xs"
    >
      {LEGEND.map(({ category, label }) => {
        const style = STATUS_STYLE[category];
        const Icon = style.icon;

        return (
          <li key={category} className="inline-flex items-center gap-1.5">
            <span className={cn('size-3 rounded-sm border border-l-4', style.block)} />
            <Icon className={cn('size-3.5', style.text)} aria-hidden="true" />
            {label}
          </li>
        );
      })}
    </ul>
  );
}

export function TherapistDayBoard({
  appointments,
  dateLabel,
  isLoading,
  isFetching,
  isFiltered,
  canCreate,
  dateKey,
  timeZone,
  onOpen,
}: {
  appointments: Appointment[];
  /** The day on show, written out in full. */
  dateLabel: string;
  /** The day on show as `DD-MM-YYYY`: a new one scrolls the grid into place, and the grid marks
   *  the current time while it is the Tenant's today. */
  dateKey: string;
  /** The Tenant's time zone, which "today" and "now" are read in. */
  timeZone: string;
  isLoading: boolean;
  isFetching: boolean;
  /** A Therapist filter is narrowing the day. */
  isFiltered: boolean;
  /** The user may book, so the "nothing booked" state offers Book Appointment. */
  canCreate: boolean;
  onOpen: (appointment: Appointment) => void;
}) {
  const board = buildTherapistDayBoard(appointments);
  const therapistCount = board.columns.filter(({ therapist }) => therapist).length;
  const { columns } = board;
  const { firstStart, lastEnd } = board;
  const nowMinutes = nowOnDay(useTenantClock(timeZone), dateKey, board.dayStart, board.dayEnd);

  return (
    <section className="space-y-4" aria-labelledby="therapist-day-heading">
      <div className="flex items-start gap-2 px-1">
        <CiCalendar className="text-primary mt-1 size-5 shrink-0" aria-hidden="true" />
        <div>
          <h2 id="therapist-day-heading" className="font-heading text-lg font-semibold">
            {dateLabel}
          </h2>
          <p className="text-muted-foreground text-sm">
            Each Therapist&apos;s booked Appointments for the day, by time.
          </p>
        </div>
      </div>

      <SkeletonCrossfade isLoading={isLoading} skeleton={<TherapistDayBoardSkeleton />}>
        {appointments.length === 0 ? (
          <Card>
            <CardContent>
              {isFiltered ? (
                <EmptyState
                  tone="neutral"
                  icon={PiMagnifyingGlassDuotone}
                  title="No results found"
                  description="This Therapist has no Appointments booked on this day."
                />
              ) : (
                <EmptyState
                  tone="teal"
                  icon={PiCalendarBlankDuotone}
                  title="No Appointments on this day"
                  description="Booked Appointments appear here, grouped by Therapist."
                  actions={
                    canCreate ? (
                      <Button type="button" asChild>
                        <Link href="/appointments/new">
                          <PiPlusLight className="size-4" />
                          Book Appointment
                        </Link>
                      </Button>
                    ) : null
                  }
                />
              )}
            </CardContent>
          </Card>
        ) : (
          <div
            className={cn('space-y-4', isFetching && 'opacity-70 transition-opacity')}
            aria-busy={isFetching}
          >
            <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
              <StatCard
                label="Appointments"
                value={board.appointmentCount}
                icon={CiCalendar}
                tone="primary"
              />
              <StatCard label="Therapists booked" value={therapistCount} icon={PiUsersThreeLight} />
              <StatCard
                label="Booked time"
                value={
                  <span className="text-xl whitespace-nowrap sm:text-3xl">
                    {formatDuration(board.bookedMinutes)}
                  </span>
                }
                hint={
                  board.unknownEndCount > 0
                    ? `Leaves out ${board.unknownEndCount} with no recorded end`
                    : undefined
                }
                icon={CiTimer}
              />
              <StatCard
                label="First starts"
                value={
                  <span className="text-xl whitespace-nowrap sm:text-3xl">
                    {firstStart === null ? 'No time' : formatClockTime(firstStart)}
                  </span>
                }
                hint={
                  firstStart === null
                    ? undefined
                    : lastEnd === null
                      ? 'Last end not recorded'
                      : `Last ends ${formatClockTime(lastEnd)}`
                }
                icon={CiClock2}
              />
            </div>

            <ScheduleLegend />

            {columns.length > 0 ? (
              <>
                <div className="hidden lg:block">
                  <ScheduleGrid
                    columns={columns}
                    dayStart={board.dayStart}
                    dayEnd={board.dayEnd}
                    nowMinutes={nowMinutes}
                    firstStart={board.firstStart}
                    scrollKey={dateKey}
                    timeZone={timeZone}
                    onOpen={onOpen}
                  />
                </div>
                <div className="lg:hidden">
                  <ScheduleAgenda columns={columns} onOpen={onOpen} />
                </div>
              </>
            ) : null}

            {board.unplaced.length > 0 ? (
              <Card className="gap-3">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <CiUser className="size-4" aria-hidden="true" />
                    Appointments with no time recorded
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <ol className="grid gap-2 md:grid-cols-2">
                    {board.unplaced.map((appointment) => (
                      <AgendaItem key={appointment.id} appointment={appointment} onOpen={onOpen} />
                    ))}
                  </ol>
                </CardContent>
              </Card>
            ) : null}
          </div>
        )}
      </SkeletonCrossfade>
    </section>
  );
}

// The board's loading shape: the stat row, the legend and a grid of Therapist columns.
function TherapistDayBoardSkeleton() {
  return (
    <div className="space-y-4" aria-hidden="true">
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <StatCardSkeleton key={index} />
        ))}
      </div>
      <div className="flex flex-wrap gap-4 px-1">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-4 w-24" />
        ))}
      </div>
      {/* The grid's own widths: a 5.5rem time column, then fixed 14rem Therapist columns. */}
      <div className="bg-card overflow-hidden rounded-xl border">
        <div className="bg-muted flex border-b">
          <div className="w-22 shrink-0 border-r p-3">
            <Skeleton className="h-3 w-10" />
          </div>
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="w-56 shrink-0 space-y-1.5 border-r p-3">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-3 w-40" />
            </div>
          ))}
        </div>
        {Array.from({ length: 8 }, (_, index) => (
          <div key={index} className="flex h-10 border-b last:border-b-0">
            <div className="w-22 shrink-0 border-r px-3 pt-1">
              <Skeleton className="h-3 w-14" />
            </div>
            {Array.from({ length: 3 }, (_, column) => (
              <div key={column} className="w-56 shrink-0 border-r" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
