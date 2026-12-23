import type { DoctorDayPlan } from '@/lib/doctor-roster';
import { cn } from '@/lib/utils';

import { planLabel, planTone } from '../_utils/roster-view';
import { DAY_TONES } from './day-tone';

export function PlanPill({ plan }: { plan: DoctorDayPlan }) {
  const tone = DAY_TONES[planTone(plan)];

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium',
        tone.surface
      )}
    >
      <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', tone.solid)} />
      {planLabel(plan)}
    </span>
  );
}
