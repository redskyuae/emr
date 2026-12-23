import { z } from 'zod';

import { cycleDayOf, startOfWeek, addDays, type RosterSchedule } from '@/lib/doctor-roster';

import { isDateOnly } from './roster-view';

const DAYS_PER_WEEK = 7;
const PATTERN_DAYS = 14;

/**
 * The rotas worked on each day of a two week cycle, indexed by cycle day. A weekly schedule holds
 * the same rotas in both weeks, so switching to two weeks starts from what is on screen.
 */
export type SchedulePattern = number[][];

export function createRegularScheduleFormSchema(today: string) {
  return z
    .object({
      doctorId: z.string().min(1, 'Choose a Doctor.'),
      cycleWeeks: z.union([z.literal(1), z.literal(2)]),
      slotFromDate: z
        .string()
        .refine(isDateOnly, 'Choose a date.')
        .refine((value) => !isDateOnly(value) || value >= today, "Past days can't be changed."),
      slotToDate: z.string().refine(isDateOnly, 'Choose a date.'),
      slotDurationMinutes: z.string(),
      pattern: z
        .array(z.array(z.number()))
        .refine((days) => days.some((rotaIds) => rotaIds.length > 0), {
          message: 'Choose hours for at least one day.',
        }),
    })
    .refine(
      (data) =>
        !isDateOnly(data.slotToDate) ||
        !isDateOnly(data.slotFromDate) ||
        data.slotToDate >= data.slotFromDate,
      { path: ['slotToDate'], message: 'Must be on or after the first date.' }
    );
}

export type RegularScheduleFormValues = z.infer<ReturnType<typeof createRegularScheduleFormSchema>>;

export function emptyPattern(): SchedulePattern {
  return Array.from({ length: PATTERN_DAYS }, () => []);
}

/** The Regular Schedule in force on a date, or the next one to start. */
export function findRegularSchedule<Schedule extends RosterSchedule>(
  schedules: Schedule[],
  doctorId: number,
  date: string
): Schedule | undefined {
  return schedules
    .filter((schedule) => schedule.doctorId === doctorId && schedule.slotToDate >= date)
    .sort((left, right) => left.slotFromDate.localeCompare(right.slotFromDate))[0];
}

export function toPattern({ cycleDays, cycleWeeks }: RosterSchedule): SchedulePattern {
  return Array.from({ length: PATTERN_DAYS }, (_, index) =>
    cycleDays
      .filter(
        ({ cycleDay }) => cycleDay === null || cycleDay === index % (cycleWeeks * DAYS_PER_WEEK)
      )
      .map(({ rotaId }) => rotaId)
  );
}

/** Repeats the week that holds `date` in both weeks of the pattern. */
export function repeatWeekOf(pattern: SchedulePattern, date: string): SchedulePattern {
  const firstDay = cycleDayOf(startOfWeek(date), 2);
  return pattern.map((_, index) => pattern[firstDay + (index % DAYS_PER_WEEK)]);
}

export function setPatternDay(
  pattern: SchedulePattern,
  cycleDay: number,
  rotaIds: number[],
  cycleWeeks: 1 | 2
): SchedulePattern {
  return pattern.map((current, index) =>
    index === cycleDay || (cycleWeeks === 1 && index % DAYS_PER_WEEK === cycleDay % DAYS_PER_WEEK)
      ? rotaIds
      : current
  );
}

/** The weeks shown in the form, in calendar order from the one that holds `date`. */
export function patternWeeks(date: string, cycleWeeks: 1 | 2) {
  return Array.from({ length: cycleWeeks }, (_, week) => {
    const monday = addDays(startOfWeek(date), week * DAYS_PER_WEEK);

    return {
      monday,
      cycleDays: Array.from({ length: DAYS_PER_WEEK }, (__, day) =>
        cycleDayOf(addDays(monday, day), 2)
      ),
    };
  });
}

/** The days worked, as the API takes them; a day left out is a Week Off. */
export function toScheduleDays(pattern: SchedulePattern, cycleWeeks: 1 | 2) {
  return pattern
    .slice(0, cycleWeeks * DAYS_PER_WEEK)
    .map((rotaIds, cycleDay) => ({ cycleDay, rotaIds }))
    .filter(({ rotaIds }) => rotaIds.length > 0);
}
