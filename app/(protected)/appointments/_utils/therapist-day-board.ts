import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';

/** The grid's row length, matching the 15-minute rows of the Therapists' own schedule sheet. */
export const DAY_ROW_MINUTES = 15;

// The day the grid shows when nothing is booked outside it, so a light day still reads as a day.
const DEFAULT_DAY_START = 8 * 60;
const DEFAULT_DAY_END = 18 * 60;
const UNASSIGNED_KEY = 'unassigned';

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
  /** The latest end, or null when the last booking to finish has no recorded end. */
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

function minutesFromTime(value: string) {
  const match = /^(\d{1,2}):(\d{2})/.exec(value);

  if (!match) {
    return Number.NaN;
  }

  return Number(match[1]) * 60 + Number(match[2]);
}

/** `8:00 AM`, the way the Therapists' schedule sheet writes its times. */
export function formatClockTime(totalMinutes: number) {
  const hours24 = Math.floor(totalMinutes / 60) % 24;
  const minutes = totalMinutes % 60;
  const period = hours24 < 12 ? 'AM' : 'PM';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;

  return `${hours12}:${String(minutes).padStart(2, '0')} ${period}`;
}

function formatClockRange(startMinutes: number, endMinutes: number) {
  return `${formatClockTime(startMinutes)} – ${formatClockTime(endMinutes)}`;
}

/** A booking's time, saying so rather than guessing when its end was not recorded. */
export function formatBookingTime(startMinutes: number, endMinutes: number | null) {
  return endMinutes === null
    ? `${formatClockTime(startMinutes)} – end not recorded`
    : formatClockRange(startMinutes, endMinutes);
}

/** `1 h 30 min`, `45 min` or `2 h`. */
export function formatDuration(totalMinutes: number) {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours === 0) return `${minutes} min`;
  if (minutes === 0) return `${hours} h`;

  return `${hours} h ${minutes} min`;
}

/**
 * The Appointment's time: its start and end time, or else its reserved slots, where the last slot
 * runs as long as the gap between slots. One slot alone has no length the Appointment records
 * (older Consultation Appointments keep only slot starts), so its end is null rather than a guess.
 */
export function appointmentTimeRange(
  appointment: Appointment
): { startMinutes: number; endMinutes: number | null } | null {
  if (appointment.startTime && appointment.endTime) {
    const startMinutes = minutesFromTime(appointment.startTime);
    const endMinutes = minutesFromTime(appointment.endTime);

    if (Number.isFinite(startMinutes) && endMinutes > startMinutes) {
      return { startMinutes, endMinutes };
    }
  }

  const slotMinutes = appointment.slots
    .map(({ slotTime }) => minutesFromTime(slotTime))
    .filter(Number.isFinite)
    .sort((left, right) => left - right);
  const first = slotMinutes[0];
  const last = slotMinutes.at(-1);

  if (first === undefined || last === undefined) {
    return null;
  }

  const slotLength = slotMinutes.length > 1 ? slotMinutes[1] - slotMinutes[0] : 0;

  return { startMinutes: first, endMinutes: slotLength > 0 ? last + slotLength : null };
}

/** What the Patient is booked for: the Procedure, the Treatment, or the kind of Appointment. */
export function appointmentServiceLabel(appointment: Appointment) {
  return (
    appointment.treatmentSession?.procedure ??
    appointment.treatment?.name ??
    appointment.appointmentType?.name ??
    (appointment.bookingPath === 'PROCEDURE' ? 'Procedure' : 'Consultation')
  );
}

export function patientFullName(appointment: Appointment) {
  const { firstName, lastName } = appointment.patient;

  return [firstName, lastName].filter(Boolean).join(' ');
}

// The last recorded end, unless a booking with no recorded end starts at or after it: then the
// day's end is not known, and a start must not stand in for it.
function latestEnd(items: Array<Pick<PositionedAppointment, 'startMinutes' | 'endMinutes'>>) {
  const latestKnown = Math.max(...items.map(({ endMinutes }) => endMinutes ?? -Infinity));
  const endsUnknown = items.some(
    ({ startMinutes, endMinutes }) => endMinutes === null && startMinutes >= latestKnown
  );

  return endsUnknown || !Number.isFinite(latestKnown) ? null : latestKnown;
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
