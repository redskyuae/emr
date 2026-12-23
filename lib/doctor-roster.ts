/**
 * Works out what a Doctor does on a date from their Regular Schedule (DoctorSchedule) and their
 * Custom Schedules (DoctorCustomSchedule), which always win. The booking API and the Doctor
 * Schedules screen both use this, so the roster never disagrees with the slots offered.
 *
 * Every date is an ISO `YYYY-MM-DD` calendar date and every time is `HH:mm`; nothing here reads a
 * clock or a time zone.
 */

const MS_PER_DAY = 24 * 60 * 60 * 1000;

// A Monday. Cycle days are counted from it rather than from a DoctorSchedule's first date, so a
// two-week pattern keeps its rhythm when its date range is shortened or split.
const CYCLE_ANCHOR = '2024-01-01';

/** Used for Custom Schedule hours on a date no Regular Schedule covers. */
export const DEFAULT_SLOT_DURATION_MINUTES = 30;

type RosterRota = { rotaId: number; rotaName: string; toTime: string; fromTime: string };

export type RosterSchedule = {
  doctorId: number;
  cycleWeeks: number;
  slotToDate: string;
  slotFromDate: string;
  rotaDetails: RosterRota[];
  slotDurationMinutes: number;
  /** Which rota is worked on which day of the cycle; a null day means every day. */
  cycleDays: { rotaId: number; cycleDay: number | null }[];
};

export type RosterCustomSchedule = {
  type: 'HOURS' | 'WEEK_OFF' | 'LEAVE';
  toDate: string;
  doctorId: number;
  fromDate: string;
  rotaDetails: RosterRota[];
};

export type DoctorShift = RosterRota & { slotDurationMinutes: number };

export type DoctorDayPlan = {
  kind: 'HOURS' | 'WEEK_OFF' | 'LEAVE' | 'UNSCHEDULED';
  shifts: DoctorShift[];
};

export type DoctorDay<Custom extends RosterCustomSchedule = RosterCustomSchedule> = {
  /** What the Doctor does that day. */
  plan: DoctorDayPlan;
  /** What the Regular Schedule alone says. */
  regular: DoctorDayPlan;
  /** The Custom Schedule that decided `plan`, if one did. */
  custom: Custom | null;
};

function dayNumber(date: string) {
  return Math.round(Date.parse(`${date}T00:00:00Z`) / MS_PER_DAY);
}

export function addDays(date: string, days: number) {
  return new Date((dayNumber(date) + days) * MS_PER_DAY).toISOString().slice(0, 10);
}

/** Days from `from` to `to`; negative when `to` is earlier. */
export function daysBetween(from: string, to: string) {
  return dayNumber(to) - dayNumber(from);
}

export function minutesOfTime(time: string) {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

/** The day of the cycle a date falls on: 0 to 6 for a weekly pattern, 0 to 13 for two weeks. */
export function cycleDayOf(date: string, cycleWeeks: number) {
  const length = cycleWeeks * 7;
  return ((daysBetween(CYCLE_ANCHOR, date) % length) + length) % length;
}

/** The Monday of the week a date falls in. */
export function startOfWeek(date: string) {
  return addDays(date, -cycleDayOf(date, 1));
}

function byStartTime(left: DoctorShift, right: DoctorShift) {
  return left.fromTime.localeCompare(right.fromTime) || left.toTime.localeCompare(right.toTime);
}

function resolveRegular(schedules: RosterSchedule[], date: string): DoctorDayPlan {
  // A DoctorSchedule left with no rotas says nothing about any day, so it is not a week of days off.
  const covering = schedules.filter(
    (schedule) =>
      schedule.slotFromDate <= date && schedule.slotToDate >= date && schedule.cycleDays.length > 0
  );

  if (covering.length === 0) {
    return { kind: 'UNSCHEDULED', shifts: [] };
  }

  const shifts = covering
    .flatMap((schedule) => {
      const today = cycleDayOf(date, schedule.cycleWeeks);
      const worked = new Set(
        schedule.cycleDays
          .filter(({ cycleDay }) => cycleDay === null || cycleDay === today)
          .map(({ rotaId }) => rotaId)
      );

      return schedule.rotaDetails
        .filter((rota) => worked.has(rota.rotaId))
        .map((rota) => ({ ...rota, slotDurationMinutes: schedule.slotDurationMinutes }));
    })
    .sort(byStartTime);

  return shifts.length > 0 ? { kind: 'HOURS', shifts } : { kind: 'WEEK_OFF', shifts: [] };
}

function resolveCustom(custom: RosterCustomSchedule, slotDurationMinutes: number): DoctorDayPlan {
  if (custom.type !== 'HOURS') {
    return { kind: custom.type, shifts: [] };
  }

  const shifts = custom.rotaDetails
    .map((rota) => ({ ...rota, slotDurationMinutes }))
    .sort(byStartTime);

  // Its rotas were deleted since: the Doctor has no hours, and it is not a Week Off either.
  return { kind: shifts.length > 0 ? 'HOURS' : 'UNSCHEDULED', shifts };
}

export function resolveDoctorDay<Custom extends RosterCustomSchedule>({
  date,
  doctorId,
  schedules,
  customSchedules,
}: {
  date: string;
  doctorId: number;
  schedules: RosterSchedule[];
  customSchedules: Custom[];
}): DoctorDay<Custom> {
  const doctorSchedules = schedules.filter((schedule) => schedule.doctorId === doctorId);
  const regular = resolveRegular(doctorSchedules, date);
  const custom =
    customSchedules.find(
      (candidate) =>
        candidate.doctorId === doctorId && candidate.fromDate <= date && candidate.toDate >= date
    ) ?? null;

  if (!custom) {
    return { custom, regular, plan: regular };
  }

  const slotDurationMinutes =
    doctorSchedules.find((schedule) => schedule.slotFromDate <= date && schedule.slotToDate >= date)
      ?.slotDurationMinutes ?? DEFAULT_SLOT_DURATION_MINUTES;

  return { custom, regular, plan: resolveCustom(custom, slotDurationMinutes) };
}

/** Whether a whole time window falls inside one of the day's shifts. */
export function isWithinShifts(plan: DoctorDayPlan, startTime: string, endTime: string) {
  return plan.shifts.some((shift) => shift.fromTime <= startTime && shift.toTime >= endTime);
}

export function shiftsOverlap(shifts: { fromTime: string; toTime: string }[]) {
  const sorted = [...shifts].sort((left, right) => left.fromTime.localeCompare(right.fromTime));

  return sorted.some((shift, index) => index > 0 && shift.fromTime < sorted[index - 1].toTime);
}
