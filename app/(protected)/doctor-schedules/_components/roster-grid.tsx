import type { Doctor } from '@/app/api/lib/modules/doctor/schemas/doctor-schema';
import type { DoctorDay } from '@/lib/doctor-roster';
import { cycleDayOf } from '@/lib/doctor-roster';
import { cn } from '@/lib/utils';

import {
  barSlice,
  coverGaps,
  formatClock,
  formatCompactRange,
  formatDate,
  plannedHours,
  type TimeRange,
} from '../_utils/roster-view';
import { DoctorAvatar } from './doctor-avatar';
import { RosterCell } from './roster-cell';

const SATURDAY = 5;

export type RosterDaysProps = {
  today: string;
  dates: string[];
  doctors: Doctor[];
  opening: TimeRange;
  getDay: (doctorId: number, date: string) => DoctorDay;
  /** How many Appointments of a Doctor's day no longer fit their hours. */
  getMoveCount: (doctorId: number, date: string) => number;
  /** Returns nothing when the user may not change that day. */
  getOnSelect: (doctorId: number, date: string) => (() => void) | undefined;
};

export function RosterGrid({
  today,
  dates,
  getDay,
  doctors,
  opening,
  showCover,
  getOnSelect,
  getMoveCount,
}: RosterDaysProps & { showCover: boolean }) {
  const columnClass = (date: string) =>
    cn(
      'border-l',
      date === today ? 'bg-primary/6' : cycleDayOf(date, 1) >= SATURDAY && 'bg-muted/50'
    );

  return (
    // Scrolls inside itself, so many Doctors do not make the page longer. The scroll padding keeps a
    // focused day clear of the pinned dates and Cover.
    <div
      role="region"
      tabIndex={0}
      aria-label="Doctor roster"
      className="focus-visible:ring-ring/50 max-h-[max(22rem,calc(100svh-20rem))] scroll-py-20 overflow-auto outline-none focus-visible:ring-3 focus-visible:ring-inset"
    >
      <table
        className="w-full table-fixed border-separate border-spacing-0"
        style={{ minWidth: `${7 + dates.length * 4.25}rem` }}
      >
        <colgroup>
          <col className="w-28 md:w-41" />
          {dates.map((date) => (
            <col key={date} />
          ))}
        </colgroup>
        <thead className="bg-card sticky top-0 z-20">
          <tr className="*:border-b">
            <th scope="col" className="bg-card sticky left-0 z-10">
              <span className="sr-only">Doctor</span>
            </th>
            {dates.map((date) => (
              <th
                key={date}
                scope="col"
                className={cn(
                  'text-muted-foreground py-2.5 text-center text-xs font-medium',
                  columnClass(date),
                  date === today && 'text-primary font-semibold'
                )}
              >
                {date === today ? 'Today' : formatDate(date, { weekday: 'short' })}
                <span
                  className={cn(
                    'mx-auto mt-0.5 flex size-7.5 items-center justify-center rounded-full text-[15px] font-semibold tabular-nums',
                    date === today ? 'bg-primary text-primary-foreground' : 'text-foreground'
                  )}
                >
                  {Number(date.slice(8))}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {doctors.map((doctor) => {
            const days = dates.map((date) => getDay(doctor.id, date));
            const daysOff = days.filter((day) => day.plan.kind !== 'HOURS').length;

            return (
              <tr key={doctor.id} className="not-first:*:border-t">
                <th
                  scope="row"
                  className="bg-card sticky left-0 z-10 py-2 pr-2 pl-4 text-left font-normal md:pl-5"
                >
                  <span className="flex items-center gap-2.5">
                    <DoctorAvatar name={doctor.name} className="max-md:hidden" />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold break-words">{doctor.name}</span>
                      <span className="text-muted-foreground block text-xs">
                        {plannedHours(days.map((day) => day.plan))} h, {daysOff} off
                      </span>
                    </span>
                  </span>
                </th>
                {dates.map((date, index) => (
                  <td key={date} className={cn('px-1 py-3.5', columnClass(date))}>
                    <RosterCell
                      date={date}
                      layout="block"
                      opening={opening}
                      day={days[index]}
                      isPast={date < today}
                      doctorName={doctor.name}
                      onSelect={getOnSelect(doctor.id, date)}
                      moveCount={getMoveCount(doctor.id, date)}
                    />
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
        {showCover ? (
          <tfoot className="bg-card sticky bottom-0 z-20">
            <tr className="*:border-t">
              <th
                scope="row"
                className="bg-card sticky left-0 z-10 py-2.5 pr-2 pl-4 text-left align-top text-sm font-semibold md:pl-5"
              >
                Cover
                <span className="text-muted-foreground block text-xs font-normal">
                  {formatClock(opening.from)} – {formatClock(opening.to)}
                </span>
              </th>
              {dates.map((date) => {
                // Days that have passed cannot be covered any more.
                if (date < today) {
                  return <td key={date} className={columnClass(date)} />;
                }

                const gaps = coverGaps(
                  doctors.map((doctor) => getDay(doctor.id, date).plan),
                  opening
                );

                return (
                  <td
                    key={date}
                    className={cn(
                      'px-1 pt-3 pb-3.5 text-center align-top text-xs',
                      columnClass(date),
                      gaps.length > 0 ? 'text-destructive font-medium' : 'text-muted-foreground'
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className="bg-success/50 relative mb-1.5 block h-1.5 overflow-hidden rounded-full"
                    >
                      {gaps.map((gap) => (
                        <span
                          key={gap.from}
                          style={barSlice(gap, opening)}
                          className="bg-destructive absolute inset-y-0"
                        />
                      ))}
                    </span>
                    {gaps.length > 0 ? 'Gap' : 'Covered'}
                    {gaps.map((gap) => (
                      <span key={gap.from} className="block text-[11px] leading-tight">
                        {formatCompactRange(gap)}
                      </span>
                    ))}
                  </td>
                );
              })}
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  );
}
