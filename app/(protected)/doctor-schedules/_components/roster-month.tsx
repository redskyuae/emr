import { Fragment } from 'react';

import { tableHeadCellClass, tableHeadRowClass } from '@/components/ui/table-styles';
import { startOfWeek } from '@/lib/doctor-roster';
import { cn } from '@/lib/utils';

import { formatDate } from '../_utils/roster-view';
import { RosterCell } from './roster-cell';
import type { RosterDaysProps } from './roster-grid';

export function RosterMonth({
  today,
  dates,
  getDay,
  doctors,
  opening,
  getOnSelect,
  getMoveCount,
}: RosterDaysProps) {
  return (
    <div className="overflow-x-auto">
      <table
        className="w-full table-fixed border-collapse text-sm"
        style={{ minWidth: `${5 + doctors.length * 8}rem` }}
      >
        <colgroup>
          <col className="w-20 sm:w-32" />
          {doctors.map((doctor) => (
            <col key={doctor.id} />
          ))}
        </colgroup>
        <thead>
          <tr className={tableHeadRowClass}>
            <th scope="col" className={cn(tableHeadCellClass, 'bg-muted sticky left-0 z-10')}>
              Date
            </th>
            {doctors.map((doctor) => (
              <th
                key={doctor.id}
                scope="col"
                className={cn(tableHeadCellClass, 'break-words normal-case')}
              >
                {doctor.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {dates.map((date, index) => {
            const monday = startOfWeek(date);

            return (
              <Fragment key={date}>
                {index === 0 || date === monday ? (
                  <tr className="bg-muted/40 border-t">
                    <th
                      scope="colgroup"
                      colSpan={doctors.length + 1}
                      className="text-muted-foreground px-5 py-1.5 text-left text-xs font-medium"
                    >
                      Week of {formatDate(monday, { day: 'numeric', month: 'long' })}
                    </th>
                  </tr>
                ) : null}
                <tr className="border-t">
                  <th
                    scope="row"
                    className={cn(
                      'bg-card sticky left-0 z-10 px-3 text-left font-medium whitespace-nowrap sm:pl-5',
                      date === today && 'text-primary font-semibold'
                    )}
                  >
                    {date === today ? 'Today' : formatDate(date, { weekday: 'short' })}{' '}
                    {Number(date.slice(8))}
                  </th>
                  {doctors.map((doctor) => (
                    <td key={doctor.id} className="px-1.5 py-1.5 last:pr-3 sm:px-2 sm:last:pr-5">
                      <RosterCell
                        date={date}
                        layout="line"
                        opening={opening}
                        isPast={date < today}
                        doctorName={doctor.name}
                        day={getDay(doctor.id, date)}
                        onSelect={getOnSelect(doctor.id, date)}
                        moveCount={getMoveCount(doctor.id, date)}
                      />
                    </td>
                  ))}
                </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
