'use client';

import { CiCircleAlert } from 'react-icons/ci';

import { isTenantOwner } from '@/app/lib/auth-route-guards';
import { useCurrentUserQuery } from '@/app/queries/identity-access/useCurrentUser';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

import { TenantDetailsCard, TenantDetailsCardSkeleton } from './tenant-details-card';
import { TenantTimeZoneCard, TenantTimeZoneCardSkeleton } from './tenant-time-zone-card';

export function TenantProfilePageImpl() {
  const { data: currentUser, isLoading, isError, refetch } = useCurrentUserQuery();

  if (isLoading) {
    return (
      <div className="max-w-3xl space-y-4" aria-label="Loading Tenant Profile">
        <TenantDetailsCardSkeleton />
        <TenantTimeZoneCardSkeleton />
      </div>
    );
  }

  if (isError || !currentUser) {
    return (
      <Alert variant="destructive" className="max-w-3xl">
        <CiCircleAlert className="size-4" />
        <AlertTitle>Could not load the Tenant Profile</AlertTitle>
        <AlertDescription className="space-y-3">
          <p>Something went wrong loading your Tenant. Please try again.</p>
          <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
            Retry
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="max-w-3xl space-y-4">
      <TenantDetailsCard tenant={currentUser.tenant} />
      <TenantTimeZoneCard
        // Re-mounts the form when another tab or the save changes the stored time zone.
        key={currentUser.tenant.timeZone}
        tenant={currentUser.tenant}
        canEdit={isTenantOwner(currentUser.membership)}
      />
    </div>
  );
}
