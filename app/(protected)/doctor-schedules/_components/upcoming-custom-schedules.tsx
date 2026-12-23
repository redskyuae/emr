import { PiCalendarCheckDuotone, PiPencilSimpleLight, PiTrashLight } from 'react-icons/pi';

import type { DoctorCustomSchedule } from '@/app/api/lib/modules/doctor-custom-schedule/schemas/doctor-custom-schedule-schema';
import { EmptyState } from '@/components/app/empty-state';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { resolveDoctorDay } from '@/lib/doctor-roster';

import { formatDate, formatPeriod, type Roster } from '../_utils/roster-view';
import { PlanPill } from './plan-pill';

type UpcomingCustomSchedulesProps = {
  canEdit: boolean;
  roster: Roster<DoctorCustomSchedule>;
  customSchedules: DoctorCustomSchedule[];
  onEdit: (id: number) => void;
  onRemove: (id: number) => void;
  getDoctorName: (doctorId: number) => string;
};

export function UpcomingCustomSchedules({
  roster,
  onEdit,
  canEdit,
  onRemove,
  getDoctorName,
  customSchedules,
}: UpcomingCustomSchedulesProps) {
  return (
    <Card className="gap-0 pb-0">
      <CardHeader className="pb-4">
        <CardTitle>Upcoming Custom Schedules</CardTitle>
        <CardDescription>Days that differ from the Regular Schedule.</CardDescription>
      </CardHeader>
      {customSchedules.length === 0 ? (
        <EmptyState
          size="sm"
          tone="teal"
          className="border-t"
          icon={PiCalendarCheckDuotone}
          title="No Custom Schedules"
          description="Every upcoming day follows the Regular Schedule."
        />
      ) : (
        <ul className="divide-y border-t">
          {customSchedules.map((custom) => {
            const doctorName = getDoctorName(custom.doctorId);
            const period = formatPeriod(custom.fromDate, custom.toDate);
            const { plan } = resolveDoctorDay({
              ...roster,
              date: custom.fromDate,
              doctorId: custom.doctorId,
            });

            return (
              <li key={custom.id} className="flex items-center gap-3.5 px-5 py-3">
                <span
                  aria-hidden="true"
                  className="text-muted-foreground w-12 shrink-0 rounded-lg border py-1 text-center text-xs leading-tight"
                >
                  {formatDate(custom.fromDate, { month: 'short' })}
                  <span className="text-foreground block text-lg leading-tight font-semibold tabular-nums">
                    {Number(custom.fromDate.slice(8))}
                  </span>
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <p>
                    <span className="font-semibold">{doctorName}</span>{' '}
                    <span className="text-muted-foreground">{period}</span>
                  </p>
                  <p className="flex flex-wrap items-center gap-2">
                    <PlanPill plan={plan} />
                    {custom.reason ? (
                      <span className="text-muted-foreground break-words">{custom.reason}</span>
                    ) : null}
                  </p>
                </div>
                {canEdit ? (
                  <div className="flex shrink-0 gap-1">
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => onEdit(custom.id)}
                      aria-label={`Edit Custom Schedule for ${doctorName}, ${period}`}
                    >
                      <PiPencilSimpleLight />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="hover:text-destructive"
                      onClick={() => onRemove(custom.id)}
                      aria-label={`Remove Custom Schedule for ${doctorName}, ${period}`}
                    >
                      <PiTrashLight />
                    </Button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
