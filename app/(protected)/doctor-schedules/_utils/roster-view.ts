import {
  addDays,
  daysBetween,
  isWithinShifts,
  minutesOfTime,
  resolveDoctorDay,
  type DoctorDayPlan,
  type RosterCustomSchedule,
  type RosterSchedule,
} from '@/lib/doctor-roster';

export type Roster<Custom extends RosterCustomSchedule = RosterCustomSchedule> = {
  schedules: RosterSchedule[];
  customSchedules: Custom[];
};

export type TimeRange = { from: number; to: number };

/** How a day is coloured: by when its hours fall, or by why there are none. */
export type DayTone = 'morning' | 'day' | 'evening' | 'off' | 'leave' | 'none';

const MORNING_ENDS_BY = 16 * 60;
const EVENING_STARTS_FROM = 14 * 60;

// A Regular Schedule can run for years; a preview need not look further than this.
const MAX_PREVIEW_DAYS = 400;

export function formatClock(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const clock = `${hours % 12 || 12}${rest ? `:${String(rest).padStart(2, '0')}` : ''}`;

  return `${clock} ${hours % 24 < 12 ? 'AM' : 'PM'}`;
}

export function formatTime(time: string) {
  return formatClock(minutesOfTime(time));
}

export function formatHours({ fromTime, toTime }: { fromTime: string; toTime: string }) {
  return `${formatTime(fromTime)} – ${formatTime(toTime)}`;
}

/** Formats a calendar date, which has no time zone of its own. */
export function formatDate(date: string, options: Intl.DateTimeFormatOptions) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });
}

export function formatDay(date: string) {
  return formatDate(date, { weekday: 'short', day: 'numeric', month: 'short' });
}

export function formatPeriod(fromDate: string, toDate: string) {
  return fromDate === toDate
    ? formatDay(fromDate)
    : `${formatDay(fromDate)} to ${formatDay(toDate)}`;
}

export function countOf(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

export function isDateOnly(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

export function planLabel({ kind, shifts }: DoctorDayPlan) {
  if (kind === 'HOURS') return shifts.map(formatHours).join(', ');
  if (kind === 'WEEK_OFF') return 'Week off';
  if (kind === 'LEAVE') return 'Leave';
  return 'Not scheduled';
}

export function planTone({ kind, shifts }: DoctorDayPlan): DayTone {
  if (kind === 'WEEK_OFF') return 'off';
  if (kind === 'LEAVE') return 'leave';
  if (kind === 'UNSCHEDULED') return 'none';
  if (shifts.every((shift) => minutesOfTime(shift.toTime) <= MORNING_ENDS_BY)) return 'morning';
  if (minutesOfTime(shifts[0].fromTime) >= EVENING_STARTS_FROM) return 'evening';
  return 'day';
}

export function isSamePlan(left: DoctorDayPlan, right: DoctorDayPlan) {
  return left.kind === right.kind && planLabel(left) === planLabel(right);
}

export function datesBetween(fromDate: string, toDate: string) {
  const count = Math.min(daysBetween(fromDate, toDate) + 1, MAX_PREVIEW_DAYS);
  return Array.from({ length: Math.max(count, 0) }, (_, index) => addDays(fromDate, index));
}

/** Every date of the month that holds `date`. */
export function datesOfMonth(date: string) {
  const [year, month] = date.split('-').map(Number);
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Array.from({ length: days }, (_, index) => addDays(`${date.slice(0, 7)}-01`, index));
}

/** The first day of the month `months` away from the one that holds `date`. */
export function shiftMonth(date: string, months: number) {
  const [year, month] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1 + months, 1)).toISOString().slice(0, 10);
}

/** Joins overlapping and touching ranges, so no minute is counted twice. */
function mergeRanges(ranges: TimeRange[]) {
  const merged: TimeRange[] = [];

  for (const range of [...ranges].sort((left, right) => left.from - right.from)) {
    const last = merged.at(-1);

    if (last && range.from <= last.to) {
      last.to = Math.max(last.to, range.to);
    } else {
      merged.push({ ...range });
    }
  }

  return merged;
}

export function planRanges(plan: DoctorDayPlan) {
  return mergeRanges(
    plan.shifts.map(({ fromTime, toTime }) => ({
      from: minutesOfTime(fromTime),
      to: minutesOfTime(toTime),
    }))
  );
}

function totalMinutes(ranges: TimeRange[]) {
  return ranges.reduce((total, range) => total + range.to - range.from, 0);
}

export function plannedHours(plans: DoctorDayPlan[]) {
  const minutes = plans.reduce((total, plan) => total + totalMinutes(planRanges(plan)), 0);
  return Math.round(minutes / 6) / 10;
}

/** From the earliest start to the latest end of any Regular Schedule; null when there is none. */
export function openingHours(schedules: RosterSchedule[]): TimeRange | null {
  const rotas = schedules.flatMap((schedule) => schedule.rotaDetails);

  return rotas.length === 0
    ? null
    : {
        from: Math.min(...rotas.map((rota) => minutesOfTime(rota.fromTime))),
        to: Math.max(...rotas.map((rota) => minutesOfTime(rota.toTime))),
      };
}

/** The parts of the opening hours during which none of the plans has a Doctor on. */
export function coverGaps(plans: DoctorDayPlan[], opening: TimeRange): TimeRange[] {
  const gaps: TimeRange[] = [];
  let coveredUntil = opening.from;

  for (const range of mergeRanges(plans.flatMap(planRanges))) {
    if (range.from > coveredUntil) {
      gaps.push({ from: coveredUntil, to: Math.min(range.from, opening.to) });
    }

    coveredUntil = Math.max(coveredUntil, range.to);
  }

  if (coveredUntil < opening.to) {
    gaps.push({ from: coveredUntil, to: opening.to });
  }

  return gaps.filter((gap) => gap.to > gap.from);
}

export function formatGaps(gaps: TimeRange[]) {
  return gaps.map((gap) => `${formatClock(gap.from)} – ${formatClock(gap.to)}`).join(', ');
}

/** The shortest readable form, for narrow roster columns: "8–10 AM". Breaks only at the dash. */
export function formatCompactRange({ from, to }: TimeRange) {
  const start = formatClock(from);
  const end = formatClock(to);

  const range = `${start.slice(-2) === end.slice(-2) ? start.slice(0, -3) : start}–${end}`;

  return range.replaceAll(' ', '\u00a0');
}

/** A range as a slice of a bar that spans `opening`, in percent. */
export function barSlice({ from, to }: TimeRange, opening: TimeRange) {
  const length = opening.to - opening.from || 1;
  const start = Math.max(from, opening.from);
  const end = Math.min(to, opening.to);

  return {
    left: `${((start - opening.from) / length) * 100}%`,
    width: `${(Math.max(end - start, 0) / length) * 100}%`,
  };
}

type BookedAppointment = { doctorId: number; slotDate: string; startTime: string; endTime: string };

/**
 * What saving a change would do: the Appointments of the whole period that fit their Doctor's hours
 * now and no longer would, and those of `dates` with less cover than now. `dates` may stop before
 * the period does, because a preview is bounded and a Regular Schedule is not.
 */
export function scheduleImpact<Appointment extends BookedAppointment>({
  dates,
  after,
  before,
  period,
  opening,
  doctorIds,
  appointments,
}: {
  dates: string[];
  after: Roster;
  before: Roster;
  period: { fromDate: string; toDate: string };
  opening: TimeRange | null;
  doctorIds: number[];
  appointments: Appointment[];
}) {
  const fits = (roster: Roster, { doctorId, slotDate, startTime, endTime }: Appointment) =>
    isWithinShifts(
      resolveDoctorDay({ ...roster, doctorId, date: slotDate }).plan,
      startTime,
      endTime
    );
  const gapsOn = (roster: Roster, date: string) =>
    opening === null
      ? []
      : coverGaps(
          doctorIds.map((doctorId) => resolveDoctorDay({ ...roster, doctorId, date }).plan),
          opening
        );

  return {
    toReschedule: appointments.filter(
      (appointment) =>
        appointment.slotDate >= period.fromDate &&
        appointment.slotDate <= period.toDate &&
        fits(before, appointment) &&
        !fits(after, appointment)
    ),
    lessCover: dates.flatMap((date) => {
      const gaps = gapsOn(after, date);
      return totalMinutes(gaps) > totalMinutes(gapsOn(before, date)) ? [{ date, gaps }] : [];
    }),
  };
}
