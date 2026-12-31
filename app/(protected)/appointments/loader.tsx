'use client';

import { AppointmentDaySectionSkeleton } from '@/app/(protected)/appointments/_components/appointment-day-section';
import { SourceSyncBadgeSkeleton } from '@/app/(protected)/appointments/_components/source-sync-badge';
import { hasDoctorRole, isTenantAdmin } from '@/app/lib/auth-route-guards';
import { useCurrentUserQuery } from '@/app/queries/identity-access/useCurrentUser';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

export default function AppointmentsPageLoader() {
  const { data: currentUser } = useCurrentUserQuery();
  // The same rule as the page: a Doctor who is not a Tenant Admin gets no booking or Doctor filter.
  const isDoctor = currentUser
    ? hasDoctorRole(currentUser.roles) && !isTenantAdmin(currentUser)
    : false;
  const canCreate = !isDoctor && (currentUser?.permissions.includes('appointment:create') ?? false);

  return (
    <div className="space-y-4" aria-label="Loading Appointments" aria-busy="true">
      {/* The same column and gap as Tabs, so the tab body starts where it will land. */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Skeleton
            className="h-10 w-[42rem] max-w-full rounded-full"
            aria-label="Loading Appointment tabs"
          />
          <div className="flex flex-wrap items-center gap-3">
            <SourceSyncBadgeSkeleton />
            {canCreate ? (
              <Skeleton className="h-9 w-44" aria-label="Loading Book Appointment action" />
            ) : null}
          </div>
        </div>

        <div className="space-y-4">
          <Card>
            <CardContent className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center">
              <Skeleton className="h-10 lg:w-56" aria-label="Loading From Date filter" />
              {isDoctor ? null : (
                <Skeleton className="h-10 lg:w-52" aria-label="Loading Doctor filter" />
              )}
              <Skeleton className="h-10 lg:w-52" aria-label="Loading Therapist filter" />
              <Skeleton className="h-10 lg:w-48" aria-label="Loading Appointment status filter" />
              <Skeleton className="h-10 w-full lg:max-w-xs" />
              <div className="flex gap-2 lg:ml-auto" aria-label="Loading server export actions">
                <Skeleton className="h-9 w-36" aria-label="Loading Excel download action" />
                <Skeleton className="h-9 w-36" aria-label="Loading PDF download action" />
              </div>
            </CardContent>
          </Card>

          <AppointmentDaySectionSkeleton />
        </div>
      </div>
    </div>
  );
}
