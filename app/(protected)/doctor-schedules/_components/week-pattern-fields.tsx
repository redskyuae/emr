import { PiPlusLight } from 'react-icons/pi';

import { Button } from '@/components/ui/button';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { shiftsOverlap } from '@/lib/doctor-roster';
import { cn } from '@/lib/utils';

import { patternWeeks, setPatternDay, type SchedulePattern } from '../_utils/regular-schedule-form';
import { formatDate, formatHours } from '../_utils/roster-view';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export type RotaOption = { id: number; name: string; toTime: string; fromTime: string };

type WeekPatternFieldsProps = {
  /** The first date the schedule applies to; its week comes first. */
  fromDate: string;
  disabled: boolean;
  rotas: RotaOption[];
  cycleWeeks: 1 | 2;
  pattern: SchedulePattern;
  onChange: (pattern: SchedulePattern) => void;
};

export function WeekPatternFields({
  rotas,
  pattern,
  disabled,
  onChange,
  fromDate,
  cycleWeeks,
}: WeekPatternFieldsProps) {
  const weeks = patternWeeks(fromDate, cycleWeeks).map((week) => ({
    ...week,
    title:
      cycleWeeks === 1
        ? 'Every week'
        : `Week of ${formatDate(week.monday, { day: 'numeric', month: 'short' })}`,
  }));

  // Side by side the weeks share their rows, so a day with two shifts stays level with the other week.
  return (
    <div
      className={cn(
        'grid gap-x-4 gap-y-5 rounded-lg border p-3 sm:p-4',
        cycleWeeks === 2 && 'sm:grid-cols-2 sm:grid-rows-[repeat(8,auto)] sm:gap-y-2'
      )}
    >
      {weeks.map((week) => (
        <div
          key={week.monday}
          className={cn(
            'grid grid-cols-[2.25rem_minmax(0,1fr)] items-start gap-2',
            cycleWeeks === 2 && 'sm:row-span-8 sm:grid-rows-subgrid'
          )}
        >
          <p className="col-span-2 text-sm font-semibold">{week.title}</p>
          {WEEKDAYS.map((weekday, dayIndex) => (
            <div key={weekday} className="contents">
              <span className="text-muted-foreground flex h-8 items-center text-sm">{weekday}</span>
              <DayShifts
                rotas={rotas}
                disabled={disabled}
                label={`${weekday}, ${week.title.toLowerCase()}`}
                rotaIds={pattern[week.cycleDays[dayIndex]]}
                onChange={(rotaIds) =>
                  onChange(setPatternDay(pattern, week.cycleDays[dayIndex], rotaIds, cycleWeeks))
                }
              />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function DayShifts({
  label,
  rotas,
  rotaIds,
  disabled,
  onChange,
}: {
  label: string;
  disabled: boolean;
  rotaIds: number[];
  rotas: RotaOption[];
  onChange: (rotaIds: number[]) => void;
}) {
  const worked = rotas.filter((rota) => rotaIds.includes(rota.id));
  const nextShift = rotas.find((rota) => !shiftsOverlap([...worked, rota]));

  return (
    <div className="flex min-w-0 items-start gap-1">
      <div className="min-w-0 flex-1 space-y-1">
        {(rotaIds.length === 0 ? [null] : rotaIds).map((selectedId, index) => {
          const others = worked.filter((rota) => rota.id !== selectedId);

          return (
            <NativeSelect
              key={selectedId ?? 'off'}
              size="sm"
              disabled={disabled}
              value={selectedId === null ? '' : String(selectedId)}
              aria-label={index === 0 ? label : `${label}, shift ${index + 1}`}
              className={cn(
                'w-full',
                selectedId === null && '[&_select]:bg-tone-amber/10 [&_select]:text-warning'
              )}
              onChange={(event) => {
                const next = event.target.value ? [Number(event.target.value)] : [];
                onChange([...rotaIds.slice(0, index), ...next, ...rotaIds.slice(index + 1)]);
              }}
            >
              <NativeSelectOption value="">
                {rotaIds.length > 1 ? 'Remove shift' : 'Week off'}
              </NativeSelectOption>
              {rotas.map((rota) => (
                <NativeSelectOption
                  key={rota.id}
                  value={String(rota.id)}
                  disabled={rota.id !== selectedId && shiftsOverlap([...others, rota])}
                >
                  {formatHours(rota)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          );
        })}
      </div>
      {rotaIds.length > 0 ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          title="Add another shift"
          disabled={disabled || !nextShift}
          aria-label={`Add another shift, ${label}`}
          onClick={() => (nextShift ? onChange([...rotaIds, nextShift.id]) : undefined)}
        >
          <PiPlusLight />
        </Button>
      ) : null}
    </div>
  );
}
