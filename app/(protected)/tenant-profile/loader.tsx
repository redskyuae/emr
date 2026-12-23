import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

import { TenantTimeZoneCardSkeleton } from './_components/tenant-time-zone-card';

export default function TenantProfileLoader() {
  return (
    <div className="max-w-3xl space-y-4" aria-busy="true" aria-label="Loading Tenant Profile">
      <Card>
        <CardHeader>
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-4 w-72 max-w-full" />
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="space-y-2">
              <Skeleton className="h-4 w-16" />
              <Skeleton className="h-5 w-32" />
            </div>
          ))}
        </CardContent>
      </Card>

      <TenantTimeZoneCardSkeleton />
    </div>
  );
}
