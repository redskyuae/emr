import { cn } from '@/lib/utils';

import { DAY_TONES } from './day-tone';

const LEGEND = ['morning', 'day', 'evening', 'off', 'leave'] as const;

export function RosterLegend() {
  return (
    <ul className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-2 border-t px-5 py-3 text-xs">
      {LEGEND.map((tone) => (
        <li key={tone} className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className={cn('size-3 rounded-sm border', DAY_TONES[tone].surface)}
          />
          {DAY_TONES[tone].label}
        </li>
      ))}
      <li className="flex items-center gap-1.5">
        <span className="bg-primary text-primary-foreground rounded-full px-1.5 text-[11px] leading-4 font-semibold">
          Custom
        </span>
        Changed for that day
      </li>
    </ul>
  );
}
