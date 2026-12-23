import { z } from 'zod';

import { daysBetween, shiftsOverlap } from '@/lib/doctor-roster';

import { isDateOnly } from './roster-view';

const MAX_DAYS = 366;

type RotaTimes = { id: number; fromTime: string; toTime: string };

export function createCustomScheduleFormSchema(today: string, rotas: RotaTimes[]) {
  return z
    .object({
      type: z.enum(['HOURS', 'WEEK_OFF', 'LEAVE']),
      reason: z.string().trim().max(100, 'Use at most 100 characters.'),
      toDate: z.string().refine(isDateOnly, 'Choose a date.'),
      doctorId: z.string().min(1, 'Choose a Doctor.'),
      fromDate: z
        .string()
        .refine(isDateOnly, 'Choose a date.')
        .refine((value) => !isDateOnly(value) || value >= today, "Past days can't be changed."),
      rotaIds: z.array(z.number()),
      hasOtherHours: z.boolean(),
      otherName: z.string().trim(),
      otherToTime: z.string(),
      otherFromTime: z.string(),
    })
    .superRefine((data, context) => {
      const fail = (path: string, message: string) =>
        context.addIssue({ code: 'custom', path: [path], message });

      if (isDateOnly(data.fromDate) && isDateOnly(data.toDate)) {
        if (data.toDate < data.fromDate) {
          fail('toDate', 'Must be on or after the first date.');
        } else if (daysBetween(data.fromDate, data.toDate) >= MAX_DAYS) {
          fail('toDate', `Choose a date within ${MAX_DAYS} days.`);
        }
      }

      if (data.type !== 'HOURS') {
        return;
      }

      if (data.rotaIds.length === 0 && !data.hasOtherHours) {
        fail('rotaIds', 'Choose hours.');
        return;
      }

      const shifts: { fromTime: string; toTime: string }[] = rotas.filter((rota) =>
        data.rotaIds.includes(rota.id)
      );

      if (data.hasOtherHours) {
        if (!data.otherFromTime) fail('otherFromTime', 'Enter a start time.');
        if (!data.otherToTime) fail('otherToTime', 'Enter an end time.');
        if (!data.otherFromTime || !data.otherToTime) return;

        if (data.otherToTime <= data.otherFromTime) {
          fail('otherToTime', 'End time must be after start time.');
          return;
        }

        const other = { fromTime: data.otherFromTime, toTime: data.otherToTime };

        // Hours that already have a Doctor Rota use it, so they need no name.
        if (!findRotaByTimes(rotas, other) && !data.otherName) {
          fail('otherName', 'Enter a name for these hours.');
        }

        shifts.push(other);
      }

      if (shiftsOverlap(shifts)) {
        fail('rotaIds', 'Hours on the same day cannot overlap.');
      }
    });
}

export type CustomScheduleFormValues = z.infer<ReturnType<typeof createCustomScheduleFormSchema>>;

export function findRotaByTimes<Rota extends { fromTime: string; toTime: string }>(
  rotas: Rota[],
  { fromTime, toTime }: { fromTime: string; toTime: string }
) {
  return rotas.find((rota) => rota.fromTime === fromTime && rota.toTime === toTime);
}
