import { RosterSkeleton } from '@/app/(protected)/doctor-schedules/_components/doctor-schedules-skeleton';
import { Skeleton } from '@/components/ui/skeleton';

export default function DoctorSchedulesPageLoader() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading Doctor Schedules">
      <div className="flex flex-wrap items-center gap-3">
        <Skeleton className="h-10 w-full rounded-full sm:w-80" />
        <Skeleton className="h-10 w-full rounded-lg sm:w-52" />
        <div className="grid w-full grid-cols-2 gap-2 sm:ml-auto sm:flex sm:w-auto">
          <Skeleton className="h-10 rounded-lg sm:w-44" />
          <Skeleton className="h-10 rounded-lg sm:w-44" />
        </div>
      </div>
      <RosterSkeleton />
      <div className="bg-card space-y-3 rounded-xl border p-5">
        <Skeleton className="h-5 w-56" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
    </div>
  );
}
