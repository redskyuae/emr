'use client';

import { useState, useSyncExternalStore } from 'react';
import { parseAsInteger, parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs';
import { CiCircleAlert } from 'react-icons/ci';
import { PiCalendarDotsDuotone, PiStethoscopeDuotone } from 'react-icons/pi';

import { tenantLocalDateTime } from '@/app/api/lib/modules/appointment/schemas/appointment-slot';
import { getApiErrorMessage } from '@/app/queries/api-error';
import { useDoctorCustomSchedulesQuery } from '@/app/queries/doctor-schedules/useDoctorCustomSchedules';
import { useDoctorScheduleAppointmentsQuery } from '@/app/queries/doctor-schedules/useDoctorScheduleAppointments';
import { useDoctorSchedulesQuery } from '@/app/queries/doctor-schedules/useDoctorSchedules';
import { useDoctorsQuery } from '@/app/queries/doctors/useDoctors';
import { useHasPermission, useTenantTimeZone } from '@/app/queries/identity-access/useCurrentUser';
import { useDoctorRotasQuery } from '@/app/queries/rota-management/useDoctorRotas';
import { EmptyState } from '@/components/app/empty-state';
import { SkeletonCrossfade } from '@/components/app/skeleton-crossfade';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { addDays, resolveDoctorDay, startOfWeek } from '@/lib/doctor-roster';

import {
  countOf,
  datesBetween,
  datesOfMonth,
  formatDate,
  isDateOnly,
  openingHours,
  shiftMonth,
} from '../_utils/roster-view';
import { RemoveCustomScheduleDialog } from './_modals/remove-custom-schedule-dialog';
import { CustomScheduleSheet } from './_sheets/custom-schedule-sheet';
import { RegularScheduleSheet } from './_sheets/regular-schedule-sheet';
import { BookingPreview } from './booking-preview';
import { RosterSkeleton } from './doctor-schedules-skeleton';
import { DoctorSchedulesToolbar } from './doctor-schedules-toolbar';
import { RescheduleAlert } from './reschedule-alert';
import { RosterGrid } from './roster-grid';
import { RosterLegend } from './roster-legend';
import { RosterMonth } from './roster-month';
import { RosterPeriodBar } from './roster-period-bar';
import { UpcomingCustomSchedules } from './upcoming-custom-schedules';

const VIEWS = ['roster', 'month', 'preview'] as const;
const NEW = 'new';
const TWO_WEEKS_FIT = '(min-width: 1420px)';
const DEFAULT_OPENING = { from: 8 * 60, to: 22 * 60 };

function subscribeToWidth(onChange: () => void) {
  const query = window.matchMedia(TWO_WEEKS_FIT);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

function useVisibleDays() {
  const fitsTwoWeeks = useSyncExternalStore(
    subscribeToWidth,
    () => window.matchMedia(TWO_WEEKS_FIT).matches,
    () => false
  );

  return fitsTwoWeeks ? 14 : 7;
}

export function DoctorSchedulesPageImpl() {
  const [params, setParams] = useQueryStates({
    view: parseAsStringLiteral(VIEWS).withDefault('roster'),
    start: parseAsString,
    doctor: parseAsInteger,
    // Open surfaces: `new` or an id. `on` and `for` prefill a new Custom Schedule.
    custom: parseAsString,
    regular: parseAsString,
    remove: parseAsInteger,
    on: parseAsString,
    for: parseAsInteger,
    // The Booking preview's own choices.
    previewDate: parseAsString,
    previewDoctor: parseAsInteger,
  });
  const [showUnscheduled, setShowUnscheduled] = useState(false);
  const [openedAt] = useState(() => new Date());
  const visibleDays = useVisibleDays();
  const timeZone = useTenantTimeZone();
  const today = tenantLocalDateTime(openedAt, timeZone).date;

  const { data: canCreate } = useHasPermission('doctor-schedule:create');
  const { data: canUpdate } = useHasPermission('doctor-schedule:update');
  const { data: canPreview } = useHasPermission('doctor-slot:read');
  const { data: canCreateRota } = useHasPermission('doctor-rota:create');
  const { data: canReschedule } = useHasPermission('appointment:reschedule');
  const { data: canSeeAppointments } = useHasPermission('appointment:read');
  const canSaveRegular = canCreate && canUpdate;

  const start =
    params.start && isDateOnly(params.start)
      ? params.start
      : params.view === 'month'
        ? today
        : startOfWeek(today);
  const dates =
    params.view === 'month'
      ? datesOfMonth(start)
      : datesBetween(start, addDays(start, visibleDays - 1));
  const loadFrom = dates[0] < today ? dates[0] : today;

  const doctorsQuery = useDoctorsQuery({ page: 1, limit: 999 });
  const rotasQuery = useDoctorRotasQuery({ page: 1, limit: 999 });
  const schedulesQuery = useDoctorSchedulesQuery(loadFrom);
  const customSchedulesQuery = useDoctorCustomSchedulesQuery(loadFrom);
  const toRescheduleQuery = useDoctorScheduleAppointmentsQuery(
    { outsideHours: true },
    { enabled: canSeeAppointments }
  );

  const isLoading =
    doctorsQuery.isLoading ||
    rotasQuery.isLoading ||
    schedulesQuery.isLoading ||
    customSchedulesQuery.isLoading;
  const failed = [
    { what: 'Doctors', query: doctorsQuery },
    { what: 'Doctor Rotas', query: rotasQuery },
    { what: 'Regular Schedules', query: schedulesQuery },
    { what: 'Custom Schedules', query: customSchedulesQuery },
    { what: 'Appointments to reschedule', query: toRescheduleQuery },
  ].filter(({ query }) => query.isError);
  // Without all of these the roster would show days wrongly, so it is not drawn at all.
  const isRosterReady = Boolean(
    doctorsQuery.data && schedulesQuery.data && customSchedulesQuery.data
  );

  const allDoctors = doctorsQuery.data?.data ?? [];
  const doctors = allDoctors.filter((doctor) => doctor.isActive);
  const rotas = (rotasQuery.data?.data ?? []).filter((rota) => rota.isActive);
  const roster = {
    schedules: schedulesQuery.data ?? [],
    customSchedules: customSchedulesQuery.data ?? [],
  };
  const toReschedule = toRescheduleQuery.data ?? [];

  const scheduledIds = new Set(
    [...roster.schedules, ...roster.customSchedules].map((schedule) => schedule.doctorId)
  );
  const scheduledDoctors = doctors.filter((doctor) => scheduledIds.has(doctor.id));
  const unscheduledDoctors = doctors.filter((doctor) => !scheduledIds.has(doctor.id));
  const filteredDoctor = doctors.find((doctor) => doctor.id === params.doctor);
  const shownDoctors = filteredDoctor
    ? [filteredDoctor]
    : showUnscheduled
      ? [...scheduledDoctors, ...unscheduledDoctors]
      : scheduledDoctors;
  const opening = openingHours(roster.schedules);
  const hasCover = opening !== null && scheduledDoctors.length > 1;
  const previewDoctor =
    doctors.find((doctor) => doctor.id === params.previewDoctor) ??
    filteredDoctor ??
    scheduledDoctors[0] ??
    doctors[0];

  const getDoctorName = (doctorId: number) =>
    allDoctors.find((doctor) => doctor.id === doctorId)?.name ?? `Doctor ${doctorId}`;
  const getDay = (doctorId: number, date: string) =>
    resolveDoctorDay({ ...roster, doctorId, date });
  const getMoveCount = (doctorId: number, date: string) =>
    toReschedule.filter(
      (appointment) => appointment.doctorId === doctorId && appointment.slotDate === date
    ).length;

  function getOnSelect(doctorId: number, date: string) {
    if (date < today) return undefined;

    const { custom } = getDay(doctorId, date);

    if (custom) {
      return canUpdate ? () => void setParams({ custom: String(custom.id) }) : undefined;
    }

    return canCreate ? () => void setParams({ custom: NEW, on: date, for: doctorId }) : undefined;
  }

  const editingCustom =
    roster.customSchedules.find(
      (custom) => String(custom.id) === params.custom && custom.toDate >= today
    ) ?? null;
  const removing = canUpdate
    ? (roster.customSchedules.find(
        (custom) => custom.id === params.remove && custom.toDate >= today
      ) ?? null)
    : null;
  const canOpenSheets = isRosterReady && rotasQuery.isSuccess;
  const isCustomOpen =
    canOpenSheets && (params.custom === NEW ? canCreate : canUpdate && editingCustom !== null);
  const regularDoctor = doctors.find((doctor) => String(doctor.id) === params.regular);
  const isRegularOpen =
    canOpenSheets && canSaveRegular && (params.regular === NEW || regularDoctor !== undefined);

  const sheetContext = {
    today,
    roster,
    doctors,
    canSeeAppointments,
    coverOpening: hasCover ? opening : null,
    scheduledDoctorIds: scheduledDoctors.map((doctor) => doctor.id),
  };
  const closeSheets = { custom: null, regular: null, on: null, for: null };
  const showSaved = (fromDate: string) =>
    void setParams({
      ...closeSheets,
      start: params.view === 'month' ? fromDate : startOfWeek(fromDate),
    });

  // One Doctor at a time is the usual case, so a filtered screen opens on that Doctor.
  const openRegular = () =>
    void setParams({ regular: filteredDoctor ? String(filteredDoctor.id) : NEW });
  const openCustom = () =>
    void setParams({ custom: NEW, on: today, for: filteredDoctor?.id ?? null });

  const rosterProps = {
    today,
    dates,
    getDay,
    getOnSelect,
    getMoveCount,
    doctors: shownDoctors,
    opening: opening ?? DEFAULT_OPENING,
  };
  const periodTitle =
    params.view === 'month'
      ? formatDate(start, { month: 'long', year: 'numeric' })
      : `${formatDate(dates[0], { day: 'numeric', month: 'short' })} – ${formatDate(
          dates[dates.length - 1],
          { day: 'numeric', month: 'short', year: 'numeric' }
        )}`;

  const rosterCard =
    doctors.length === 0 ? (
      <Card>
        <EmptyState
          tone="violet"
          icon={PiStethoscopeDuotone}
          title="No Doctors yet"
          description="Add a Doctor first, then set their Regular Schedule here."
        />
      </Card>
    ) : (
      <Card className="gap-0 py-0">
        <RosterPeriodBar
          title={periodTitle}
          onToday={() => void setParams({ start: null })}
          onMove={(direction) =>
            void setParams({
              start:
                params.view === 'month'
                  ? shiftMonth(start, direction)
                  : addDays(start, direction * visibleDays),
            })
          }
        />
        {shownDoctors.length === 0 ? (
          <EmptyState
            tone="teal"
            icon={PiCalendarDotsDuotone}
            title="No Doctor Schedules yet"
            description="Set a Doctor's Regular Schedule to start taking bookings."
            actions={
              canSaveRegular ? <Button onClick={openRegular}>Set Regular Schedule</Button> : null
            }
          />
        ) : (
          <>
            {params.view === 'month' ? (
              <RosterMonth {...rosterProps} />
            ) : (
              <RosterGrid {...rosterProps} showCover={hasCover && !filteredDoctor} />
            )}
            <RosterLegend />
          </>
        )}
        {!filteredDoctor && unscheduledDoctors.length > 0 ? (
          <div className="border-t px-5 py-2">
            <Button
              size="sm"
              variant="link"
              className="px-0"
              aria-expanded={showUnscheduled}
              onClick={() => setShowUnscheduled((shown) => !shown)}
            >
              {showUnscheduled ? 'Hide' : 'Show'} {countOf(unscheduledDoctors.length, 'Doctor')}{' '}
              without a schedule
            </Button>
          </div>
        ) : null}
      </Card>
    );
  const upcomingCustoms = roster.customSchedules.filter(
    (custom) => custom.toDate >= today && (!filteredDoctor || custom.doctorId === filteredDoctor.id)
  );

  return (
    <>
      <Tabs
        className="gap-4"
        value={params.view}
        onValueChange={(view) =>
          void setParams({ view: VIEWS.find((option) => option === view) ?? null, start: null })
        }
      >
        <DoctorSchedulesToolbar
          doctors={doctors}
          canPreview={canPreview}
          doctorId={filteredDoctor?.id ?? null}
          showFilter={params.view !== 'preview' && doctors.length > 1}
          onOpenCustom={canCreate ? openCustom : undefined}
          onOpenRegular={canSaveRegular ? openRegular : undefined}
          onDoctorChange={(doctor) => void setParams({ doctor })}
        />

        {failed.map(({ what, query }) => (
          <Alert key={what} variant="destructive">
            <CiCircleAlert className="size-4" />
            <AlertTitle>Could not load {what}</AlertTitle>
            <AlertDescription>{getApiErrorMessage(query.error)}</AlertDescription>
          </Alert>
        ))}

        <SkeletonCrossfade isLoading={isLoading} skeleton={<RosterSkeleton />}>
          {isRosterReady ? (
            <div className="space-y-4">
              {toReschedule.length > 0 ? (
                <RescheduleAlert
                  appointments={toReschedule}
                  canReschedule={canReschedule}
                  getDoctorName={getDoctorName}
                />
              ) : null}
              <TabsContent value="roster">{rosterCard}</TabsContent>
              <TabsContent value="month">{rosterCard}</TabsContent>
              {canPreview ? (
                <TabsContent value="preview">
                  <BookingPreview
                    today={today}
                    getDay={getDay}
                    doctors={doctors}
                    doctor={previewDoctor}
                    date={params.previewDate ?? today}
                    onDateChange={(previewDate) => void setParams({ previewDate })}
                    onDoctorChange={(doctorId) => void setParams({ previewDoctor: doctorId })}
                  />
                </TabsContent>
              ) : null}
              {params.view !== 'preview' && scheduledIds.size > 0 ? (
                <UpcomingCustomSchedules
                  roster={roster}
                  canEdit={canUpdate}
                  getDoctorName={getDoctorName}
                  customSchedules={upcomingCustoms}
                  onEdit={(id) => void setParams({ custom: String(id) })}
                  onRemove={(id) => void setParams({ remove: id })}
                />
              ) : null}
            </div>
          ) : null}
        </SkeletonCrossfade>
      </Tabs>

      <RegularScheduleSheet
        {...sheetContext}
        rotas={rotas}
        open={isRegularOpen}
        onSaved={showSaved}
        doctorId={regularDoctor?.id ?? null}
        onClose={() => void setParams(closeSheets)}
      />
      <CustomScheduleSheet
        {...sheetContext}
        rotas={rotas}
        open={isCustomOpen}
        onSaved={showSaved}
        editing={editingCustom}
        canCreateRota={canCreateRota}
        onClose={() => void setParams(closeSheets)}
        onRemove={(id) => void setParams({ ...closeSheets, remove: id })}
        initial={{
          doctorId: params.for,
          date: params.on && isDateOnly(params.on) && params.on >= today ? params.on : today,
        }}
      />
      <RemoveCustomScheduleDialog
        today={today}
        customSchedule={removing}
        getDoctorName={getDoctorName}
        onClose={() => void setParams({ remove: null })}
      />
    </>
  );
}
