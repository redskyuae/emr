import type { CurrentUserTenant } from '@/app/api/lib/modules/current-user/schemas/current-user-schema';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

export function TenantDetailsCard({ tenant }: { tenant: CurrentUserTenant }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Tenant</CardTitle>
        <CardDescription>The hospital group this Workspace belongs to.</CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-4 text-sm sm:grid-cols-3">
          <div className="space-y-1">
            <dt className="text-muted-foreground">Name</dt>
            <dd className="font-medium">{tenant.name}</dd>
          </div>
          <div className="space-y-1">
            <dt className="text-muted-foreground">Slug</dt>
            <dd className="font-mono">{tenant.slug}</dd>
          </div>
          <div className="space-y-1">
            <dt className="text-muted-foreground">Status</dt>
            <dd>
              <Badge variant={tenant.isActive ? 'secondary' : 'outline'}>
                {tenant.isActive ? 'Active' : 'Inactive'}
              </Badge>
            </dd>
          </div>
        </dl>
      </CardContent>
    </Card>
  );
}

export function TenantDetailsCardSkeleton() {
  return (
    <Card>
      <CardHeader>
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </CardHeader>
      <CardContent>
        <div className="grid gap-4 sm:grid-cols-3">
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="space-y-2">
              <Skeleton className="h-4 w-16" />
              <Skeleton className="h-5 w-32" />
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
