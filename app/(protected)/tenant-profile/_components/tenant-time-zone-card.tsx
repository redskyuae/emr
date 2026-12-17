'use client';

import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { CiFloppyDisk } from 'react-icons/ci';
import { toast } from 'sonner';

import type { CurrentUserTenant } from '@/app/api/lib/modules/current-user/schemas/current-user-schema';
import { getApiErrorMessage, getApiErrors } from '@/app/queries/api-error';
import { useUpdateTenant } from '@/app/queries/tenant/useUpdateTenant';
import { TimeZoneCombobox } from '@/components/app/time-zone-combobox';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { timeZoneLabel } from '@/lib/tenant-time-zone';

import {
  tenantTimeZoneFormSchema,
  type TenantTimeZoneFormValues,
} from '../_utils/tenant-time-zone-form-schema';

/** "Thu, 17 Dec 2026, 14:05": the date and time it is now in `timeZone`. */
function localTimeIn(timeZone: string) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date());
}

export function TenantTimeZoneCard({
  tenant,
  canEdit,
}: {
  tenant: CurrentUserTenant;
  /** Only the Tenant Owner may change the Tenant Time Zone. */
  canEdit: boolean;
}) {
  const updateMutation = useUpdateTenant();
  const form = useForm<TenantTimeZoneFormValues>({
    mode: 'onTouched',
    resolver: zodResolver(tenantTimeZoneFormSchema),
    defaultValues: { timeZone: tenant.timeZone },
  });
  const {
    control,
    formState: { errors, isDirty },
  } = form;
  const selectedTimeZone = useWatch({ control, name: 'timeZone' }) || tenant.timeZone;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const response = await updateMutation.mutateAsync({
        tenantId: tenant.id,
        request: { timeZone: values.timeZone },
      });

      form.reset({ timeZone: response.data.timeZone });
      toast.success(`Time zone set to ${timeZoneLabel(response.data.timeZone)}.`);
    } catch (error) {
      const [message] = getApiErrors(error);

      form.setError('timeZone', { type: 'server', message: message ?? getApiErrorMessage(error) });
      toast.error(getApiErrorMessage(error));
    }
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Time zone</CardTitle>
        <CardDescription>
          Appointment slots, Visit dates, check-in and every &ldquo;today&rdquo; in the app follow
          this clock, wherever staff sign in from.
        </CardDescription>
      </CardHeader>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void onSubmit();
        }}
      >
        <CardContent className="space-y-4">
          {canEdit ? (
            <Field data-invalid={!!errors.timeZone}>
              <FieldLabel htmlFor="tenant-time-zone">Tenant time zone</FieldLabel>
              <Controller
                control={control}
                name="timeZone"
                render={({ field }) => (
                  <TimeZoneCombobox
                    id="tenant-time-zone"
                    value={field.value}
                    onValueChange={field.onChange}
                    disabled={updateMutation.isPending}
                    invalid={!!errors.timeZone}
                    describedBy="tenant-time-zone-now"
                  />
                )}
              />
              <FieldDescription id="tenant-time-zone-now">
                Now there: {localTimeIn(selectedTimeZone)}
              </FieldDescription>
              <FieldError errors={[errors.timeZone]} />
            </Field>
          ) : (
            <dl className="space-y-1 text-sm">
              <dt className="text-muted-foreground">Tenant time zone</dt>
              <dd className="font-medium">{timeZoneLabel(tenant.timeZone)}</dd>
              <dd className="text-muted-foreground">Now there: {localTimeIn(tenant.timeZone)}</dd>
            </dl>
          )}

          <p className="text-muted-foreground text-xs">
            {canEdit
              ? 'Changing it moves “today” for everyone in this Tenant. Appointments already booked keep the date and time they were booked for.'
              : 'Only the Tenant Owner can change the time zone.'}
          </p>
        </CardContent>

        {canEdit ? (
          <CardFooter className="justify-end">
            <Button
              type="submit"
              disabled={!isDirty || updateMutation.isPending}
              aria-busy={updateMutation.isPending}
            >
              {updateMutation.isPending ? <Spinner /> : <CiFloppyDisk />}
              {updateMutation.isPending ? 'Saving' : 'Save time zone'}
            </Button>
          </CardFooter>
        ) : null}
      </form>
    </Card>
  );
}

export function TenantTimeZoneCardSkeleton() {
  return (
    <Card>
      <CardHeader>
        <Skeleton className="h-5 w-28" />
        <Skeleton className="h-4 w-full max-w-md" />
      </CardHeader>
      <CardContent className="space-y-2">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-4 w-56" />
      </CardContent>
      <CardFooter className="justify-end">
        <Skeleton className="h-9 w-36" />
      </CardFooter>
    </Card>
  );
}
