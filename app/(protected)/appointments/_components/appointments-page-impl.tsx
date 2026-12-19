'use client';

import Link from 'next/link';
import { DEFAULT_TENANT_TIME_ZONE } from '@/lib/tenant-time-zone';
import { useEffect, useState } from 'react';
import { parseAsInteger, useQueryState } from 'nuqs';
import { useDebouncedValue } from '@tanstack/react-pacer';
import { CiCalendar, CiCalendarDate, CiCircleAlert, CiViewColumn } from 'react-icons/ci';
import { PiArrowsClockwiseLight, PiPlusLight } from 'react-icons/pi';

import { getApiErrorMessage } from '@/app/queries/api-error';
import { useAppointmentStatusesQuery } from '@/app/queries/appointment-masters/statuses/useAppointmentStatuses';
import { useAppointmentsQuery } from '@/app/queries/appointments/useAppointments';
import { useCurrentUserQuery } from '@/app/queries/identity-access/useCurrentUser';
import { useDoctorsQuery } from '@/app/queries/doctors/useDoctors';
import { useTherapistsQuery } from '@/app/queries/therapists/useTherapists';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useListSearchAnalytics } from '@/hooks/use-list-search-analytics';
import { captureAnalyticsEvent } from '@/lib/analytics/analytics-client';
import {
  fromDateParamToDisplayDate,
  toDateInputValue,
  formatLongDisplayDate,
  isDisplayDate,
  todayDisplayDate,
  tomorrowDisplayDate,
} from '../_utils/appointment-date';
import { getPaginationCorrection } from '../_utils/appointment-pagination';
import { AppointmentDaySection } from './appointment-day-section';
import { AppointmentsTabToolbar } from './appointments-tab-toolbar';
import { TherapistDayBoard } from './therapist-day-board';
import { TherapistDayToolbar } from './therapist-day-toolbar';
import { CancelAppointmentDialog } from './_modals/cancel-appointment-dialog';
import { DeleteAppointmentDialog } from './_modals/delete-appointment-dialog';
import { TherapistDayExportDialog } from './_modals/therapist-day-export-dialog';
import { AppointmentDetailSheet } from './_sheets/appointment-detail-sheet';
import { EditAppointmentSheet } from './_sheets/edit-appointment-sheet';

const PAGE_SIZE = 5;
const TODAY_STATUS_CATEGORIES = ['SCHEDULED', 'CONFIRMED', 'CHECKED_IN', 'COMPLETED'] as const;
const UPCOMING_STATUS_CATEGORIES = ['SCHEDULED', 'CONFIRMED', 'CHECKED_IN'] as const;
// The whole day on one board, so a Therapist's day is never split across pages.
const THERAPIST_DAY_LIMIT = 999;
const VIEWS = ['today', 'upcoming', 'therapist-day'] as const;

type AppointmentView = (typeof VIEWS)[number];

function toAppointmentId(value: string | null) {
  return value && /^\d+$/.test(value) ? Number(value) : null;
}

function toAppointmentView(value: string | null): AppointmentView {
  return VIEWS.find((view) => view === value) ?? 'today';
}

export function AppointmentsPageImpl() {
  const [doctorParam, setDoctorParam] = useQueryState('doctor');
  const [therapistParam, setTherapistParam] = useQueryState('therapist');
  const [statusParam, setStatusParam] = useQueryState('status');
  const [viewParam, setViewParam] = useQueryState('view');
  const [fromParam, setFromParam] = useQueryState('from');
  // The Therapist Day View's day, `DD-MM-YYYY`; tomorrow when absent.
  const [dateParam, setDateParam] = useQueryState('date');
  const [todayPageParam, setTodayPage] = useQueryState('todayPage', parseAsInteger.withDefault(1));
  const [upcomingPageParam, setUpcomingPage] = useQueryState(
    'upcomingPage',
    parseAsInteger.withDefault(1)
  );
  const [appointmentParam, setAppointmentParam] = useQueryState('appointment');
  const [editParam, setEditParam] = useQueryState('edit');
  const [cancelParam, setCancelParam] = useQueryState('cancel');
  const [deleteParam, setDeleteParam] = useQueryState('delete');
  // `therapist-day` while the Therapist Day Schedule download is open (ADR 0010).
  const [exportParam, setExportParam] = useQueryState('export');
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch] = useDebouncedValue(searchTerm, { wait: 300 });

  const { data: currentUser } = useCurrentUserQuery();
  const canCreate = currentUser?.permissions.includes('appointment:create') ?? false;
  const canUpdate = currentUser?.permissions.includes('appointment:update') ?? false;
  const canDelete = currentUser?.permissions.includes('appointment:delete') ?? false;
  const canCancel = currentUser?.permissions.includes('appointment:cancel') ?? false;
  const canReschedule = currentUser?.permissions.includes('appointment:reschedule') ?? false;
  const canExport = currentUser?.permissions.includes('appointment:export') ?? false;
  const openEdit = canUpdate
    ? (appointment: { id: number }) => void setEditParam(String(appointment.id))
    : undefined;
  const openCancel = canCancel
    ? (appointment: { id: number }) => void setCancelParam(String(appointment.id))
    : undefined;
  const openDelete = canDelete
    ? (appointment: { id: number }) => void setDeleteParam(String(appointment.id))
    : undefined;
  const tenantTimeZone = currentUser?.tenant.timeZone ?? DEFAULT_TENANT_TIME_ZONE;

  const now = new Date();
  const todayDate = todayDisplayDate(now, tenantTimeZone);
  const tomorrowDate = tomorrowDisplayDate(now, tenantTimeZone);
  const customFromDate = fromDateParamToDisplayDate(fromParam);
  const upcomingFromDate = customFromDate ?? tomorrowDate;
  const upcomingStatusCategories = customFromDate
    ? TODAY_STATUS_CATEGORIES
    : UPCOMING_STATUS_CATEGORIES;
  const todayPage = Number.isInteger(todayPageParam) && todayPageParam > 0 ? todayPageParam : 1;
  const upcomingPage =
    Number.isInteger(upcomingPageParam) && upcomingPageParam > 0 ? upcomingPageParam : 1;
  const activeView = toAppointmentView(viewParam);
  const therapistDayDate = isDisplayDate(dateParam) ? dateParam : tomorrowDate;
  const doctorId = doctorParam ? Number(doctorParam) : undefined;
  const therapistId = therapistParam ? Number(therapistParam) : undefined;
  const appointmentStatusId = statusParam ? Number(statusParam) : undefined;
  const selectedAppointmentId = toAppointmentId(appointmentParam);

  const sharedFilters = {
    doctorId,
    therapistId,
    appointmentStatusId,
    query: debouncedSearch || undefined,
  };
  const isFiltered = Boolean(
    doctorId || therapistId || appointmentStatusId || debouncedSearch.trim()
  );
  const todayAppointmentsQuery = useAppointmentsQuery(
    {
      ...sharedFilters,
      slotDate: todayDate,
      page: todayPage,
      limit: PAGE_SIZE,
      statusCategories: [...TODAY_STATUS_CATEGORIES],
    },
    { enabled: activeView === 'today' }
  );
  const upcomingAppointmentsQuery = useAppointmentsQuery(
    {
      ...sharedFilters,
      fromDate: upcomingFromDate,
      page: upcomingPage,
      limit: PAGE_SIZE,
      statusCategories: [...upcomingStatusCategories],
    },
    { enabled: activeView === 'upcoming' }
  );
  const therapistDayQuery = useAppointmentsQuery(
    {
      therapistId,
      slotDate: therapistDayDate,
      limit: THERAPIST_DAY_LIMIT,
      statusCategories: [...TODAY_STATUS_CATEGORIES],
    },
    { enabled: activeView === 'therapist-day' }
  );
  const doctorsQuery = useDoctorsQuery({ page: 1, limit: 100, status: 'active' });
  const therapistsQuery = useTherapistsQuery({ page: 1, limit: 999 });
  const statusesQuery = useAppointmentStatusesQuery({ page: 1, limit: 999 });

  const todayAppointments = todayAppointmentsQuery.data?.data ?? [];
  const upcomingAppointments = upcomingAppointmentsQuery.data?.data ?? [];
  const therapistDayAppointments = therapistDayQuery.data?.data ?? [];
  const therapistDayTotal = therapistDayQuery.data?.meta.total ?? 0;
  const appointments = [...todayAppointments, ...upcomingAppointments];
  const todayMeta = todayAppointmentsQuery.data?.meta;
  const upcomingMeta = upcomingAppointmentsQuery.data?.meta;

  useListSearchAnalytics('appointments', {
    term: debouncedSearch,
    query: activeView === 'today' ? todayAppointmentsQuery : upcomingAppointmentsQuery,
    resultCount: (activeView === 'today' ? todayMeta : upcomingMeta)?.total,
  });
  const findAppointment = (param: string | null) =>
    appointments.find((appointment) => appointment.id === toAppointmentId(param)) ?? null;
  const editingAppointment = canUpdate ? findAppointment(editParam) : null;
  const cancellingAppointment = canCancel ? findAppointment(cancelParam) : null;
  const deletingAppointment = canDelete ? findAppointment(deleteParam) : null;

  useEffect(() => {
    const correction = getPaginationCorrection({
      pageParam: todayPageParam,
      normalizedPage: todayPage,
      totalPages: todayMeta?.totalPages,
      isPlaceholderData: todayAppointmentsQuery.isPlaceholderData,
    });

    if (correction !== undefined) {
      void setTodayPage(correction);
    }
  }, [
    setTodayPage,
    todayAppointmentsQuery.isPlaceholderData,
    todayMeta?.totalPages,
    todayPage,
    todayPageParam,
  ]);

  useEffect(() => {
    const correction = getPaginationCorrection({
      pageParam: upcomingPageParam,
      normalizedPage: upcomingPage,
      totalPages: upcomingMeta?.totalPages,
      isPlaceholderData: upcomingAppointmentsQuery.isPlaceholderData,
    });

    if (correction !== undefined) {
      void setUpcomingPage(correction);
    }
  }, [
    setUpcomingPage,
    upcomingAppointmentsQuery.isPlaceholderData,
    upcomingMeta?.totalPages,
    upcomingPage,
    upcomingPageParam,
  ]);

  function resetPages() {
    void setTodayPage(1);
    void setUpcomingPage(1);
  }

  function recordFilter(
    filter: 'status' | 'doctor' | 'therapist' | 'date_range',
    value: string | null
  ) {
    if (value) {
      captureAnalyticsEvent('list_filtered', { list: 'appointments', filter });
    }
  }

  const toolbarDisabled =
    doctorsQuery.isLoading || therapistsQuery.isLoading || statusesQuery.isLoading;

  const isSearchPending = searchTerm !== debouncedSearch;
  const todayLoading =
    todayAppointmentsQuery.isLoading || todayAppointmentsQuery.isPlaceholderData || isSearchPending;
  const upcomingLoading =
    upcomingAppointmentsQuery.isLoading ||
    upcomingAppointmentsQuery.isPlaceholderData ||
    isSearchPending;
  const therapistDayLoading = therapistDayQuery.isLoading || therapistDayQuery.isPlaceholderData;

  const toolbarProps = {
    appointmentStatusId: statusParam,
    appointmentStatuses: statusesQuery.data?.data ?? [],
    doctorId: doctorParam,
    doctors: doctorsQuery.data?.data ?? [],
    onAppointmentStatusChange: (value: string | null) => {
      void setStatusParam(value);
      resetPages();
      recordFilter('status', value);
    },
    onDoctorChange: (value: string | null) => {
      void setDoctorParam(value);
      resetPages();
      recordFilter('doctor', value);
    },
    onSearchChange: (value: string) => {
      setSearchTerm(value);
      resetPages();
    },
    onTherapistChange: (value: string | null) => {
      void setTherapistParam(value);
      resetPages();
      recordFilter('therapist', value);
    },
    searchTerm,
    therapistId: therapistParam,
    therapists: therapistsQuery.data?.data ?? [],
  };

  return (
    <div className="space-y-4">
      <Tabs
        value={activeView}
        onValueChange={(value) => {
          const view = toAppointmentView(value);
          void setViewParam(view === 'today' ? null : view);
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList
            aria-label="Appointment schedule views"
            className="max-w-full [scrollbar-width:none] justify-start overflow-x-auto [&::-webkit-scrollbar]:hidden"
          >
            <TabsTrigger value="today">
              <CiCalendar aria-hidden="true" />
              Today&apos;s Appointments
            </TabsTrigger>
            <TabsTrigger value="upcoming">
              <CiCalendarDate aria-hidden="true" />
              Upcoming Appointments
            </TabsTrigger>
            <TabsTrigger value="therapist-day">
              <CiViewColumn aria-hidden="true" />
              Therapist Day View
            </TabsTrigger>
          </TabsList>

          {canCreate ? (
            <Button type="button" asChild>
              <Link href="/appointments/new">
                <PiPlusLight className="size-4" />
                Book Appointment
              </Link>
            </Button>
          ) : null}
        </div>

        <TabsContent value="today" className="space-y-4">
          <AppointmentsTabToolbar
            {...toolbarProps}
            exportFilters={{
              slotDate: todayDate,
              doctorId,
              therapistId,
              appointmentStatusId,
              query: debouncedSearch || undefined,
              statusCategories: [...TODAY_STATUS_CATEGORIES],
            }}
            hasAppointments={(todayMeta?.total ?? 0) > 0}
            disabled={toolbarDisabled || todayLoading || todayAppointmentsQuery.isFetching}
          />

          {todayAppointmentsQuery.isError ? (
            <Alert variant="destructive">
              <CiCircleAlert className="size-4" />
              <AlertTitle>Could not load Today&apos;s Appointments</AlertTitle>
              <AlertDescription>
                {getApiErrorMessage(todayAppointmentsQuery.error)}
              </AlertDescription>
            </Alert>
          ) : (
            <AppointmentDaySection
              id="today-appointments"
              kind="today"
              title="Today's Appointments"
              appointments={todayAppointments}
              total={todayMeta?.total ?? 0}
              totalPages={todayMeta?.totalPages ?? 0}
              page={todayPage}
              pageSize={PAGE_SIZE}
              isLoading={todayLoading}
              isFetching={todayAppointmentsQuery.isFetching}
              description={`Appointments scheduled for today, ${todayDate}.`}
              isFiltered={isFiltered}
              canCreate={canCreate}
              onPageChange={(page) => void setTodayPage(page)}
              onEdit={openEdit}
              onCancel={openCancel}
              onDelete={openDelete}
              canReschedule={canReschedule}
            />
          )}
        </TabsContent>

        <TabsContent value="upcoming" className="space-y-4">
          <AppointmentsTabToolbar
            {...toolbarProps}
            exportFilters={{
              fromDate: upcomingFromDate,
              doctorId,
              therapistId,
              appointmentStatusId,
              query: debouncedSearch || undefined,
              statusCategories: [...upcomingStatusCategories],
            }}
            fromDateValue={toDateInputValue(upcomingFromDate)}
            hasCustomFromDate={Boolean(customFromDate)}
            onFromDateChange={(value) => {
              void setFromParam(value);
              void setUpcomingPage(1);
              recordFilter('date_range', value);
            }}
            hasAppointments={(upcomingMeta?.total ?? 0) > 0}
            disabled={toolbarDisabled || upcomingLoading || upcomingAppointmentsQuery.isFetching}
          />

          {upcomingAppointmentsQuery.isError ? (
            <Alert variant="destructive">
              <CiCircleAlert className="size-4" />
              <AlertTitle>Could not load Upcoming Appointments</AlertTitle>
              <AlertDescription>
                {getApiErrorMessage(upcomingAppointmentsQuery.error)}
              </AlertDescription>
            </Alert>
          ) : (
            <AppointmentDaySection
              id="upcoming-appointments"
              kind="upcoming"
              title="Upcoming Appointments"
              appointments={upcomingAppointments}
              total={upcomingMeta?.total ?? 0}
              totalPages={upcomingMeta?.totalPages ?? 0}
              page={upcomingPage}
              pageSize={PAGE_SIZE}
              isLoading={upcomingLoading}
              isFetching={upcomingAppointmentsQuery.isFetching}
              description={
                customFromDate
                  ? `Appointments from ${customFromDate} onward.`
                  : `Future Appointments from ${tomorrowDate} onward.`
              }
              isFiltered={isFiltered || Boolean(customFromDate)}
              filteredEmptyDescription={
                customFromDate ? 'No Appointments match the current filters.' : undefined
              }
              canCreate={canCreate}
              onPageChange={(page) => void setUpcomingPage(page)}
              onEdit={openEdit}
              onCancel={openCancel}
              onDelete={openDelete}
              canReschedule={canReschedule}
            />
          )}
        </TabsContent>

        <TabsContent value="therapist-day" className="space-y-4">
          <TherapistDayToolbar
            date={therapistDayDate}
            todayDate={todayDate}
            tomorrowDate={tomorrowDate}
            onDateChange={(date) => void setDateParam(date === tomorrowDate ? null : date)}
            therapistId={therapistParam}
            therapists={therapistsQuery.data?.data ?? []}
            onTherapistChange={toolbarProps.onTherapistChange}
            onDownload={canExport ? () => void setExportParam('therapist-day') : undefined}
            disabled={therapistsQuery.isLoading}
          />

          {therapistDayQuery.isError ? (
            <Alert variant="destructive">
              <CiCircleAlert className="size-4" />
              <AlertTitle>Could not load the Therapist Day View</AlertTitle>
              <AlertDescription>
                <p>{getApiErrorMessage(therapistDayQuery.error)}</p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-2"
                  disabled={therapistDayQuery.isFetching}
                  onClick={() => void therapistDayQuery.refetch()}
                >
                  <PiArrowsClockwiseLight className="size-4" aria-hidden="true" />
                  {therapistDayQuery.isFetching ? 'Retrying...' : 'Retry'}
                </Button>
              </AlertDescription>
            </Alert>
          ) : (
            <>
              {therapistDayTotal > therapistDayAppointments.length ? (
                <Alert>
                  <CiCircleAlert className="size-4" />
                  <AlertTitle>Showing part of the day</AlertTitle>
                  <AlertDescription>
                    {`Only the first ${therapistDayAppointments.length} of ${therapistDayTotal} Appointments fit on the board. Filter by Therapist to see the rest.`}
                  </AlertDescription>
                </Alert>
              ) : null}
              <TherapistDayBoard
                appointments={therapistDayAppointments}
                dateLabel={formatLongDisplayDate(therapistDayDate)}
                isLoading={therapistDayLoading}
                isFetching={therapistDayQuery.isFetching}
                isFiltered={Boolean(therapistId)}
                canCreate={canCreate}
                dateKey={therapistDayDate}
                timeZone={tenantTimeZone}
                onOpen={(appointment) => void setAppointmentParam(String(appointment.id))}
              />
            </>
          )}
        </TabsContent>
      </Tabs>

      <AppointmentDetailSheet
        appointmentId={selectedAppointmentId}
        showTherapistNotes={activeView === 'therapist-day'}
        onClose={() => void setAppointmentParam(null)}
      />
      {canExport && activeView === 'therapist-day' && exportParam === 'therapist-day' ? (
        <TherapistDayExportDialog
          date={therapistDayDate}
          therapistId={therapistId}
          onClose={() => void setExportParam(null)}
        />
      ) : null}
      {editingAppointment ? (
        <EditAppointmentSheet
          key={editingAppointment.id}
          appointment={editingAppointment}
          onClose={() => void setEditParam(null)}
        />
      ) : null}
      {deletingAppointment ? (
        <DeleteAppointmentDialog
          appointment={deletingAppointment}
          onClose={() => void setDeleteParam(null)}
        />
      ) : null}
      {cancellingAppointment ? (
        <CancelAppointmentDialog
          appointment={cancellingAppointment}
          onClose={() => void setCancelParam(null)}
        />
      ) : null}
    </div>
  );
}
