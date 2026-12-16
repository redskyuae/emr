import { appointmentTimeRange } from '@/app/api/lib/modules/appointment/appointment-schedule-time';
import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';

/** The grid's row length, matching the 15-minute rows of the Therapists' own schedule sheet. */
export const DAY_ROW_MINUTES = 15;

// The day the grid shows when nothing is booked outside it, so a light day still reads as a day.
const DEFAULT_DAY_START = 8 * 60;
const DEFAULT_DAY_END = 18 * 60;
const UNASSIGNED_KEY = 'unassigned';
// The grid opens this long before what it focuses on, so the run-up stays in view.
const SCROLL_LEAD_MINUTES = 30;

type ScheduleTherapist = { id: number; name: string };

type PositionedAppointment = {
  appointment: Appointment;
  startMinutes: number;
  /** Null when no end was recorded (a single slot of an older Consultation Appointment). */
  endMinutes: number | null;
  /** Where the booking's box ends on the grid: its end, or one row after its start without one. */
  blockEndMinutes: number;
  /** Zero-based track inside the column; overlapping Appointments sit side by side. */
  lane: number;
  /** How many tracks the overlapping group this Appointment belongs to needs. */
  laneCount: number;
};

export type TherapistDayColumn = {
  key: string;
  therapist: ScheduleTherapist | null;
  appointments: PositionedAppointment[];
  bookedMinutes: number;
  firstStart: number;
  /** The latest end, or null when any booking in the column has no recorded end. */
  lastEnd: number | null;
};

type ScheduleBoard = {
  columns: TherapistDayColumn[];
  /** Appointments with no slot times, which cannot be placed on the grid. */
  unplaced: Appointment[];
  dayStart: number;
  dayEnd: number;
  bookedMinutes: number;
  /** The day's first start and last end across every column; null with nothing on the grid. */
  firstStart: number | null;
  lastEnd: number | null;
  /** Bookings on the grid with no recorded end, which booked time leaves out. */
  unknownEndCount: number;
  appointmentCount: number;
};

// The last end, or null when any booking has no recorded end: it could be the one to finish
// last, so a recorded end must not stand in for the day's.
function latestEnd(items: Array<Pick<PositionedAppointment, 'endMinutes'>>) {
  const ends = items.flatMap(({ endMinutes }) => (endMinutes === null ? [] : [endMinutes]));

  return ends.length === 0 || ends.length < items.length ? null : Math.max(...ends);
}

// Greedy interval colouring: each Appointment takes the first track that is free at its start, and
// every Appointment in a run of overlaps shares that run's track count so their widths line up.
function assignLanes(
  items: Array<Omit<PositionedAppointment, 'lane' | 'laneCount'>>
): PositionedAppointment[] {
  const positioned: PositionedAppointment[] = [];
  let group: PositionedAppointment[] = [];
  let laneEnds: number[] = [];
  let groupEnd = -Infinity;

  const closeGroup = () => {
    for (const item of group) item.laneCount = laneEnds.length;
    positioned.push(...group);
    group = [];
    laneEnds = [];
  };

  for (const item of items) {
    if (item.startMinutes >= groupEnd) closeGroup();

    let lane = laneEnds.findIndex((end) => end <= item.startMinutes);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = item.blockEndMinutes;
    groupEnd = Math.max(groupEnd, item.blockEndMinutes);
    group.push({ ...item, lane, laneCount: 1 });
  }

  closeGroup();

  return positioned;
}

function floorToRow(minutes: number) {
  return Math.floor(minutes / DAY_ROW_MINUTES) * DAY_ROW_MINUTES;
}

function ceilToRow(minutes: number) {
  return Math.ceil(minutes / DAY_ROW_MINUTES) * DAY_ROW_MINUTES;
}

/**
 * Lays one day's Appointments out as the Therapists' schedule: a column per Therapist (by name,
 * Appointments with no Therapist last), each Appointment placed by time, and a day range that
 * covers every booking.
 */
export function buildTherapistDayBoard(appointments: Appointment[]): ScheduleBoard {
  const byTherapist = new Map<
    string,
    {
      therapist: ScheduleTherapist | null;
      items: Array<Omit<PositionedAppointment, 'lane' | 'laneCount'>>;
    }
  >();
  const unplaced: Appointment[] = [];
  let earliest = Infinity;
  let latest = -Infinity;

  for (const appointment of appointments) {
    const range = appointmentTimeRange(appointment);

    if (!range) {
      unplaced.push(appointment);
      continue;
    }

    const therapist = appointment.therapist ?? null;
    const key = therapist ? String(therapist.id) : UNASSIGNED_KEY;
    const entry = byTherapist.get(key) ?? { therapist, items: [] };

    const blockEndMinutes = range.endMinutes ?? range.startMinutes + DAY_ROW_MINUTES;

    entry.items.push({ appointment, ...range, blockEndMinutes });
    byTherapist.set(key, entry);
    earliest = Math.min(earliest, range.startMinutes);
    latest = Math.max(latest, blockEndMinutes);
  }

  const columns = [...byTherapist.entries()]
    .map(([key, { therapist, items }]): TherapistDayColumn => {
      const sorted = [...items].sort(
        (left, right) =>
          left.startMinutes - right.startMinutes ||
          left.blockEndMinutes - right.blockEndMinutes ||
          left.appointment.id - right.appointment.id
      );

      return {
        key,
        therapist,
        appointments: assignLanes(sorted),
        bookedMinutes: sorted.reduce(
          (total, { startMinutes, endMinutes }) =>
            endMinutes === null ? total : total + (endMinutes - startMinutes),
          0
        ),
        firstStart: sorted[0].startMinutes,
        lastEnd: latestEnd(sorted),
      };
    })
    .sort((left, right) => {
      if (!left.therapist) return 1;
      if (!right.therapist) return -1;

      return left.therapist.name.localeCompare(right.therapist.name);
    });

  const placed = columns.flatMap((column) => column.appointments);

  return {
    columns,
    unplaced,
    firstStart:
      placed.length > 0 ? Math.min(...placed.map(({ startMinutes }) => startMinutes)) : null,
    lastEnd: placed.length > 0 ? latestEnd(placed) : null,
    dayStart: floorToRow(Math.min(DEFAULT_DAY_START, earliest)),
    dayEnd: Math.min(24 * 60, ceilToRow(Math.max(DEFAULT_DAY_END, latest))),
    bookedMinutes: columns.reduce((total, column) => total + column.bookedMinutes, 0),
    unknownEndCount: columns.reduce(
      (total, column) =>
        total + column.appointments.filter(({ endMinutes }) => endMinutes === null).length,
      0
    ),
    appointmentCount: appointments.length,
  };
}

/** The start of every grid row from `dayStart` up to, not including, `dayEnd`. */
export function dayRowStarts(dayStart: number, dayEnd: number) {
  const rows: number[] = [];

  for (let minutes = dayStart; minutes < dayEnd; minutes += DAY_ROW_MINUTES) {
    rows.push(minutes);
  }

  return rows;
}

/** Where the current time sits on the grid, or null when it falls outside the day shown. */
export function nowOnGrid(nowMinutes: number | null, dayStart: number, dayEnd: number) {
  return nowMinutes !== null && nowMinutes >= dayStart && nowMinutes < dayEnd ? nowMinutes : null;
}

/**
 * The time the grid opens scrolled to: a little before now when now is on the grid, otherwise a
 * little before the first booking, so the board does not open on empty early rows.
 */
export function gridScrollStart(
  board: { dayStart: number; firstStart: number | null },
  nowMinutes: number | null
) {
  const focus = nowMinutes ?? board.firstStart;

  return focus === null
    ? board.dayStart
    : Math.max(board.dayStart, floorToRow(focus - SCROLL_LEAD_MINUTES));
}
