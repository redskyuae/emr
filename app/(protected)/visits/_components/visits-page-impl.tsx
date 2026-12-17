'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useQueryState } from 'nuqs';
import { useDebouncedValue } from '@tanstack/react-pacer';
import { CiCircleAlert, CiSearch } from 'react-icons/ci';
import { PiCaretLeftLight, PiCaretRightLight } from 'react-icons/pi';
import { toast } from 'sonner';

import type { Visit } from '@/app/api/lib/modules/visit/schemas/visit-schema';
import { getApiErrorMessage } from '@/app/queries/api-error';
import { useDoctorsQuery } from '@/app/queries/doctors/useDoctors';
import { useStartConsultation } from '@/app/queries/visits/useStartConsultation';
import { useVisitsQuery } from '@/app/queries/visits/useVisits';
import {
  useDoctorScope,
  useHasPermission,
  useTenantTimeZone,
} from '@/app/queries/identity-access/useCurrentUser';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Skeleton } from '@/components/ui/skeleton';
import { SkeletonCrossfade } from '@/components/app/skeleton-crossfade';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  VISITS_PAGE_SIZE,
  toDateInputValue,
  toDisplayDate,
  todayDisplayDate,
} from '../_utils/visit-status';
import { CancelVisitDialog } from './_modals/cancel-visit-dialog';
import { VisitQueueSummary } from './visit-queue-summary';
import { VisitsQueueEmptyState } from './visits-queue-empty-state';
import { VisitsTable, VisitsTableSkeleton } from './visits-table';

const ALL_FILTER = 'all';

export function VisitsPageImpl() {
  const router = useRouter();
  const [dateParam, setDateParam] = useQueryState('date');
  const [doctorParam, setDoctorParam] = useQueryState('doctor');
  const [statusParam, setStatusParam] = useQueryState('status');
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch] = useDebouncedValue(searchTerm, { wait: 300 });
  const [page, setPage] = useState(1);
  const [visitPendingCancel, setVisitPendingCancel] = useState<Visit | null>(null);

  // A Doctor sees only their own Visits, so the Doctor filter is theirs and not a choice; the
  // board waits for the Current User rather than briefly listing every Doctor's Visits.
  const { data: doctorScope } = useDoctorScope();
  const ownDoctorId = doctorScope?.isDoctor ? doctorScope.doctorId : undefined;
  const isDoctor = doctorScope?.isDoctor ?? false;
  const isUnlinkedDoctor = isDoctor && ownDoctorId === null;
  const canListVisits = doctorScope !== undefined && !isUnlinkedDoctor;

  // The board is a day view: the date always resolves to something, defaulting to the
  // Tenant's today (the day the server gives a Visit checked in now) until the user picks another.
  const tenantTimeZone = useTenantTimeZone();
  const visitDate = dateParam ?? todayDisplayDate(tenantTimeZone);
  const filterDoctorId =
    doctorParam && doctorParam !== ALL_FILTER ? Number(doctorParam) : undefined;
  const doctorId = isDoctor ? (ownDoctorId ?? undefined) : filterDoctorId;
  const status = statusParam && statusParam !== ALL_FILTER ? statusParam : undefined;

  const visitsQuery = useVisitsQuery(
    {
      visitDate,
      doctorId,
      status,
      query: debouncedSearch || undefined,
      page,
      limit: VISITS_PAGE_SIZE,
    },
    { enabled: canListVisits }
  );
  const doctorsQuery = useDoctorsQuery(
    { page: 1, limit: 100, status: 'active' },
    { enabled: doctorScope !== undefined && !isDoctor }
  );

  const startMutation = useStartConsultation();

  const { data: canCreate } = useHasPermission('visit:create');
  // The same values the query uses, so the empty state always agrees with the queue on screen.
  const isFiltered = Boolean((!isDoctor && filterDoctorId) || status || debouncedSearch.trim());
  const { data: canStart } = useHasPermission('visit:start');
  const { data: canCancel } = useHasPermission('visit:cancel');

  const visits = visitsQuery.data?.data ?? [];
  const meta = visitsQuery.data?.meta;
  const total = meta?.total ?? 0;
  const totalPages = meta?.totalPages ?? 0;
  const rangeStart = total > 0 ? (page - 1) * VISITS_PAGE_SIZE + 1 : 0;
  const rangeEnd = Math.min(page * VISITS_PAGE_SIZE, total);
  const pendingVisitId = startMutation.isPending ? startMutation.variables : null;

  async function handleStart(visit: Visit) {
    try {
      await startMutation.mutateAsync(visit.id);
      toast.success(`${visit.visitNumber} is now in consultation.`);
      router.push(`/visits/${visit.id}`);
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    }
  }

  return (
    <>
      <div className="space-y-4">
        {isUnlinkedDoctor ? (
          <Alert>
            <CiCircleAlert className="size-4" />
            <AlertTitle>No Doctor profile is linked to your account</AlertTitle>
            <AlertDescription>
              Your Visits appear here once a Tenant Admin links your user to a Doctor.
            </AlertDescription>
          </Alert>
        ) : (
          <VisitQueueSummary
            visitDate={visitDate}
            doctorId={doctorId}
            status={status}
            enabled={canListVisits}
            onStatusChange={(next) => {
              setPage(1);
              void setStatusParam(next);
            }}
          />
        )}

        <Card className="py-0">
          <CardContent className="flex flex-col gap-3 p-3 lg:flex-row lg:items-center">
            <Input
              type="date"
              aria-label="Visit date"
              className="lg:w-44"
              value={toDateInputValue(visitDate)}
              onChange={(event) => {
                setPage(1);
                void setDateParam(event.target.value ? toDisplayDate(event.target.value) : null);
              }}
            />

            {isDoctor ? null : (
              <SkeletonCrossfade
                isLoading={doctorsQuery.isLoading}
                className="lg:w-52"
                skeleton={<Skeleton className="h-10 w-full" aria-label="Loading Doctor filter" />}
              >
                <Select
                  value={doctorParam ?? ALL_FILTER}
                  onValueChange={(value) => {
                    setPage(1);
                    void setDoctorParam(value === ALL_FILTER ? null : value);
                  }}
                >
                  <SelectTrigger
                    className="w-full"
                    aria-label="Filter by doctor"
                    disabled={doctorsQuery.isError}
                  >
                    <SelectValue placeholder="All doctors" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL_FILTER}>All doctors</SelectItem>
                    {(doctorsQuery.data?.data ?? []).map((doctor) => (
                      <SelectItem key={doctor.id} value={String(doctor.id)}>
                        {doctor.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </SkeletonCrossfade>
            )}

            <InputGroup className="lg:ml-auto lg:max-w-xs">
              <InputGroupAddon>
                <CiSearch className="size-4" />
              </InputGroupAddon>
              <InputGroupInput
                type="search"
                value={searchTerm}
                onChange={(event) => {
                  setSearchTerm(event.target.value);
                  setPage(1);
                }}
                placeholder="Search visit, MRN or name..."
                aria-label="Search visits"
              />
            </InputGroup>
          </CardContent>
        </Card>

        {visitsQuery.isError ? (
          <Alert variant="destructive">
            <CiCircleAlert className="size-4" />
            <AlertTitle>Could not load Visits</AlertTitle>
            <AlertDescription>{getApiErrorMessage(visitsQuery.error)}</AlertDescription>
          </Alert>
        ) : null}

        {!isDoctor && doctorsQuery.isError ? (
          <Alert variant="destructive">
            <CiCircleAlert className="size-4" />
            <AlertTitle>Could not load Doctor filter</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center gap-2">
              {getApiErrorMessage(doctorsQuery.error)}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void doctorsQuery.refetch()}
              >
                Retry
              </Button>
            </AlertDescription>
          </Alert>
        ) : null}

        {visitsQuery.isError || isUnlinkedDoctor ? null : (
          <SkeletonCrossfade isLoading={visitsQuery.isPending} skeleton={<VisitsTableSkeleton />}>
            {visits.length === 0 ? (
              <VisitsQueueEmptyState
                visitDate={visitDate}
                isFiltered={isFiltered}
                canCreate={canCreate}
              />
            ) : (
              <div className="space-y-4">
                <VisitsTable
                  visits={visits}
                  now={visitsQuery.dataUpdatedAt}
                  pendingVisitId={pendingVisitId}
                  canStart={canStart}
                  canCancel={canCancel}
                  onStart={(visit) => void handleStart(visit)}
                  onCancel={setVisitPendingCancel}
                />

                {totalPages > 1 ? (
                  <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
                    <p className="text-muted-foreground text-sm">
                      Showing {rangeStart}&ndash;{rangeEnd} of {total}
                    </p>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={page <= 1}
                        onClick={() => setPage((current) => Math.max(1, current - 1))}
                      >
                        <PiCaretLeftLight className="size-4" />
                        Previous
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={page >= totalPages}
                        onClick={() => setPage((current) => current + 1)}
                      >
                        Next
                        <PiCaretRightLight className="size-4" />
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </SkeletonCrossfade>
        )}
      </div>

      <CancelVisitDialog visit={visitPendingCancel} onClose={() => setVisitPendingCancel(null)} />
    </>
  );
}
