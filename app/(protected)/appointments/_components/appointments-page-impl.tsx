'use client';

import Link from 'next/link';
import { DEFAULT_TENANT_TIME_ZONE } from '@/lib/tenant-time-zone';
import { useEffect, useState } from 'react';
import { parseAsInteger, useQueryState } from 'nuqs';
import { useDebouncedValue } from '@tanstack/react-pacer';
import { CiCalendar, CiCalendarDate, CiCircleAlert, CiViewColumn } from 'react-icons/ci';
import { PiArrowsClockwiseLight, PiPlusLight } from 'react-icons/pi';

import { isTenantAdmin } from '@/app/lib/auth-route-guards';
import { getApiErrorMessage } from '@/app/queries/api-error';
import { useAppointmentStatusesQuery } from '@/app/queries/appointment-masters/statuses/useAppointmentStatuses';
import { useAppointmentQuery } from '@/app/queries/appointments/useAppointment';
import { useAppointmentsQuery } from '@/app/queries/appointments/useAppointments';
import { useCurrentUserQuery, useDoctorScope } from '@/app/queries/identity-access/useCurrentUser';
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
import { canDeleteAppointment, canEditAppointment } from '../_utils/appointment-actions';
import { canSetAppointmentTreatment, type TreatmentEditor } from '../_utils/appointment-treatment';
import { getPaginationCorrection } from '../_utils/appointment-pagination';
import { AppointmentDaySection } from './appointment-day-section';
import { AppointmentsTabToolbar } from './appointments-tab-toolbar';
import { SourceSyncBadge } from './source-sync-badge';
import { TherapistDayBoard } from './therapist-day-board';
import { TherapistDayToolbar } from './therapist-day-toolbar';
import { CancelAppointmentDialog } from './_modals/cancel-appointment-dialog';
import { DeleteAppointmentDialog } from './_modals/delete-appointment-dialog';
import { SetTreatmentDialog } from './_modals/set-treatment-dialog';
import { TherapistDayExportDialog } from './_modals/therapist-day-export-dialog';
import { AppointmentDetailSheet } from './_sheets/appointment-detail-sheet';
import { EditAppointmentSheet } from './_sheets/edit-appointment-sheet';

const PAGE_SIZE = 5;
const TODAY_STATUS_CATEGORIES = ['SCHEDULED', 'CONFIRMED', 'CHECKED_IN', 'COMPLETED'] as const;
const UPCOMING_STATUS_CATEGORIES = ['SCHEDULED', 'CONFIRMED', 'CHECKED_IN'] as const;
// Views that can reach an earlier day also show who missed it.
const PAST_STATUS_CATEGORIES = [...TODAY_STATUS_CATEGORIES, 'NO_SHOW'] as const;
// The whole day on one board, so a Therapist's day is never split across pages.
const THERAPIST_DAY_LIMIT = 999;
const VIEWS = ['today', 'upcoming', 'therapist-day'] as const;

type AppointmentView = (typeof VIEWS)[number];

function toAppointmentView(value: string | null): AppointmentView {
  return VIEWS.find((view) => view === value) ?? 'today';
}

/** The Appointment id in a URL parameter, or null when it holds none. */
function toAppointmentId(value: string | null) {
  return value && /^\d+$/.test(value) ? Number(value) : null;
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
  const [deleteParam, setDeleteParam] = useQueryState('delete');
  const [cancelParam, setCancelParam] = useQueryState('cancel');
  // The Appointment whose Treatment is being added or changed.
  const [treatmentParam, setTreatmentParam] = useQueryState('treatment');
  // `therapist-day` while the Therapist Day Schedule download is open (ADR 0010).
  const [exportParam, setExportParam] = useQueryState('export');
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch] = useDebouncedValue(searchTerm, { wait: 300 });

  const { data: currentUser } = useCurrentUserQuery();
  const canCancel = currentUser?.permissions.includes('appointment:cancel') ?? false;
  const canReschedule = currentUser?.permissions.includes('appointment:reschedule') ?? false;
  const canExport = currentUser?.permissions.includes('appointment:export') ?? false;
  const openEdit = currentUser?.permissions.includes('appointment:update')
    ? (appointment: { id: number }) => void setEditParam(String(appointment.id))
    : undefined;
  const openDelete = currentUser?.permissions.includes('appointment:delete')
    ? (appointment: { id: number }) => void setDeleteParam(String(appointment.id))
    : undefined;
  const openCancel = canCancel
    ? (appointment: { id: number }) => void setCancelParam(String(appointment.id))
    : undefined;
  // A Tenant Admin has every option on every Appointment, even when they are also a Doctor.
  const isAdmin = currentUser ? isTenantAdmin(currentUser) : false;
  const linkedDoctor = currentUser?.user.doctorProfile;
  const treatmentEditor: TreatmentEditor = {
    isAdmin,
    doctorId: linkedDoctor?.isActive ? linkedDoctor.id : null,
  };
  const openTreatment =
    currentUser?.permissions.includes('patient-treatment-plan:assign') &&
    currentUser.permissions.includes('treatment:read')
      ? (appointment: { id: number }) => void setTreatmentParam(String(appointment.id))
      : undefined;
  const openDetails = (appointment: { id: number }) =>
    void setAppointmentParam(String(appointment.id));
  const tenantTimeZone = currentUser?.tenant.timeZone ?? DEFAULT_TENANT_TIME_ZONE;

  // A Doctor sees only their own Appointments, as the API enforces, so there is no Doctor filter
  // for them; the lists wait for the Current User rather than showing the wrong filter first.
  const { data: doctorScope } = useDoctorScope();
  const isDoctor = !isAdmin && (doctorScope?.isDoctor ?? false);
  // Booking and checking in are not offered to a Doctor on this page.
  const canCreate = !isDoctor && (currentUser?.permissions.includes('appointment:create') ?? false);
  const ownDoctorId =
    !isAdmin && doctorScope?.isDoctor ? (doctorScope.doctorId ?? undefined) : undefined;
  const isUnlinkedDoctor = isDoctor && ownDoctorId === undefined;
  const canList = doctorScope !== undefined && !isUnlinkedDoctor;

  const now = new Date();
  const todayDate = todayDisplayDate(now, tenantTimeZone);
  const tomorrowDate = tomorrowDisplayDate(now, tenantTimeZone);
  const customFromDate = fromDateParamToDisplayDate(fromParam);
  const upcomingFromDate = customFromDate ?? tomorrowDate;
  const upcomingStatusCategories = customFromDate
    ? PAST_STATUS_CATEGORIES
    : UPCOMING_STATUS_CATEGORIES;
  const todayPage = Number.isInteger(todayPageParam) && todayPageParam > 0 ? todayPageParam : 1;
  const upcomingPage =
    Number.isInteger(upcomingPageParam) && upcomingPageParam > 0 ? upcomingPageParam : 1;
  const activeView = toAppointmentView(viewParam);
  const therapistDayDate = isDisplayDate(dateParam) ? dateParam : tomorrowDate;
  const filterDoctorId = !isDoctor && doctorParam ? Number(doctorParam) : undefined;
  const doctorId = ownDoctorId ?? filterDoctorId;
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
    filterDoctorId || therapistId || appointmentStatusId || debouncedSearch.trim()
  );
  const todayAppointmentsQuery = useAppointmentsQuery(
    {
      ...sharedFilters,
      slotDate: todayDate,
      page: todayPage,
      limit: PAGE_SIZE,
      statusCategories: [...TODAY_STATUS_CATEGORIES],
    },
    { enabled: canList && activeView === 'today' }
  );
  const upcomingAppointmentsQuery = useAppointmentsQuery(
    {
      ...sharedFilters,
      fromDate: upcomingFromDate,
      page: upcomingPage,
      limit: PAGE_SIZE,
      statusCategories: [...upcomingStatusCategories],
    },
    { enabled: canList && activeView === 'upcoming' }
  );
  const therapistDayQuery = useAppointmentsQuery(
    {
      therapistId,
      doctorId: ownDoctorId,
      slotDate: therapistDayDate,
      limit: THERAPIST_DAY_LIMIT,
      statusCategories: [...PAST_STATUS_CATEGORIES],
    },
    { enabled: canList && activeView === 'therapist-day' }
  );
  const doctorsQuery = useDoctorsQuery(
    { page: 1, limit: 100, status: 'active' },
    { enabled: doctorScope !== undefined && !isDoctor }
  );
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
  const cancellingAppointmentId = toAppointmentId(cancelParam);
  const cancellingAppointment = canCancel
    ? (appointments.find((appointment) => appointment.id === cancellingAppointmentId) ?? null)
    : null;

  const { data: treatmentAppointment } = useAppointmentQuery(
    openTreatment ? toAppointmentId(treatmentParam) : null
  );
  const { data: editedAppointment } = useAppointmentQuery(
    openEdit ? toAppointmentId(editParam) : null
  );
  const { data: deletedAppointment } = useAppointmentQuery(
    openDelete ? toAppointmentId(deleteParam) : null
  );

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
    !canList ||
    todayAppointmentsQuery.isLoading ||
    todayAppointmentsQuery.isPlaceholderData ||
    isSearchPending;
  const upcomingLoading =
    !canList ||
    upcomingAppointmentsQuery.isLoading ||
    upcomingAppointmentsQuery.isPlaceholderData ||
    isSearchPending;
  const therapistDayLoading =
    !canList || therapistDayQuery.isLoading || therapistDayQuery.isPlaceholderData;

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
    onDoctorChange: isDoctor
      ? undefined
      : (value: string | null) => {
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

  if (isUnlinkedDoctor) {
    return (
      <Alert>
        <CiCircleAlert className="size-4" />
        <AlertTitle>No Doctor profile is linked to your account</AlertTitle>
        <AlertDescription>
          Your Appointments appear here once a Tenant Admin links your user to a Doctor.
        </AlertDescription>
      </Alert>
    );
  }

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

          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <SourceSyncBadge timeZone={tenantTimeZone} />
            {canCreate ? (
              <Button type="button" asChild>
                <Link href="/appointments/new">
                  <PiPlusLight className="size-4" />
                  Book Appointment
                </Link>
              </Button>
            ) : null}
          </div>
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
              onOpen={openDetails}
              onEdit={openEdit}
              onDelete={openDelete}
              onSetTreatment={openTreatment}
              treatmentEditor={treatmentEditor}
              onCancel={openCancel}
              canReschedule={canReschedule}
              showCreateVisit={!isDoctor}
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
              onOpen={openDetails}
              onEdit={openEdit}
              onDelete={openDelete}
              onSetTreatment={openTreatment}
              treatmentEditor={treatmentEditor}
              onCancel={openCancel}
              canReschedule={canReschedule}
              showCreateVisit={!isDoctor}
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
                onOpen={openDetails}
              />
            </>
          )}
        </TabsContent>
      </Tabs>

      <AppointmentDetailSheet
        appointmentId={selectedAppointmentId}
        treatmentEditor={treatmentEditor}
        onSetTreatment={openTreatment}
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
      {treatmentAppointment && canSetAppointmentTreatment(treatmentAppointment, treatmentEditor) ? (
        <SetTreatmentDialog
          key={treatmentAppointment.id}
          appointment={treatmentAppointment}
          onClose={() => void setTreatmentParam(null)}
        />
      ) : null}
      {editedAppointment && canEditAppointment(editedAppointment.appointmentStatus.category) ? (
        <EditAppointmentSheet
          key={editedAppointment.id}
          appointment={editedAppointment}
          canReassignTherapist={
            currentUser?.permissions.includes('appointment:reassign-therapist') ?? false
          }
          onClose={() => void setEditParam(null)}
        />
      ) : null}
      {deletedAppointment && canDeleteAppointment(deletedAppointment.appointmentStatus.category) ? (
        <DeleteAppointmentDialog
          key={deletedAppointment.id}
          appointment={deletedAppointment}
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
