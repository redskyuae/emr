import { Skeleton } from '@/components/ui/skeleton';

const DAYS = 7;
const DOCTORS = 3;

/** The roster while it loads: the period bar, the dates, a row per Doctor and Cover. */
export function RosterSkeleton() {
  return (
    <div className="bg-card overflow-hidden rounded-xl border">
      <div className="flex items-center justify-between gap-3 border-b px-5 py-3">
        <Skeleton className="h-6 w-44" />
        <Skeleton className="h-9 w-36 rounded-lg" />
      </div>
      {/* The same height limit as the scroll area in RosterGrid. */}
      <div className="grid max-h-[max(22rem,calc(100svh-20rem))] grid-cols-[7rem_repeat(7,minmax(4.5rem,1fr))] overflow-hidden md:grid-cols-[10.25rem_repeat(7,minmax(4.5rem,1fr))]">
        <span />
        {Array.from({ length: DAYS }, (_, day) => (
          <div key={day} className="flex flex-col items-center gap-1.5 border-l py-3">
            <Skeleton className="h-3 w-8" />
            <Skeleton className="size-7 rounded-full" />
          </div>
        ))}
        {Array.from({ length: DOCTORS }, (_, doctor) => (
          <div key={doctor} className="contents">
            <div className="flex items-center gap-2.5 border-t pl-4 md:pl-5">
              <Skeleton className="size-8 shrink-0 rounded-full max-md:hidden" />
              <div className="space-y-1.5">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-3 w-16" />
              </div>
            </div>
            {Array.from({ length: DAYS }, (_, day) => (
              <div key={day} className="border-t border-l px-1 py-3.5">
                <Skeleton className="h-21 rounded-lg" />
              </div>
            ))}
          </div>
        ))}
        <div className="bg-card sticky bottom-0 space-y-1.5 border-t py-3 pl-4 md:pl-5">
          <Skeleton className="h-4 w-12" />
          <Skeleton className="h-3 w-20" />
        </div>
        {Array.from({ length: DAYS }, (_, day) => (
          <div
            key={day}
            className="bg-card sticky bottom-0 flex flex-col items-center gap-1.5 border-t border-l px-1 py-3"
          >
            <Skeleton className="h-1.5 w-full rounded-full" />
            <Skeleton className="h-3 w-10" />
          </div>
        ))}
      </div>
    </div>
  );
}
