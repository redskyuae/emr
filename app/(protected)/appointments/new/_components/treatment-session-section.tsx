'use client';

import { useState } from 'react';
import { useTenantTimeZone } from '@/app/queries/identity-access/useCurrentUser';
import { CiCircleInfo, CiWarning } from 'react-icons/ci';
import { PiArrowsClockwiseLight, PiClipboardTextLight, PiPlusLight } from 'react-icons/pi';
import {
  Controller,
  useFormState,
  type Control,
  type FieldError as FormFieldError,
} from 'react-hook-form';

import { formatPatientTreatmentPlanSessionDisplayLabel } from '@/app/api/lib/modules/patient-treatment-plan/patient-treatment-plan-session-label';

import { SkeletonCrossfade } from '@/components/app/skeleton-crossfade';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '@/components/ui/combobox';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

import type { BookAppointmentFormValues } from '../_utils/book-appointment-form-schema';
import type {
  BookingSession,
  BookingTreatment,
  TreatmentSelectionState,
} from './book-appointment-demo-data';
import { BookingStatusBadge } from './booking-status-badge';

type TreatmentSectionState = TreatmentSelectionState | 'AWAITING_PATIENT';

export function TreatmentSessionSection({
  control,
  isProvisional,
  patient,
  state,
  plans,
  treatments,
  canAssignTreatment,
  selectedTreatment,
  selectedSession,
  treatmentSearch,
  isTreatmentsLoading,
  plansError,
  treatmentsError,
  onPlanChange,
  onTreatmentChange,
  onTreatmentSearchChange,
  onSessionChange,
  onRetryPlans,
  onRetryTreatments,
  onAddSessions,
}: {
  control: Control<BookAppointmentFormValues>;
  isProvisional: boolean;
  patient: { name: string; mrn: string } | null;
  state: TreatmentSectionState;
  plans: BookingTreatment[];
  treatments: BookingTreatment[];
  canAssignTreatment: boolean;
  selectedTreatment: BookingTreatment | null;
  selectedSession: BookingSession | null;
  treatmentSearch: string;
  isTreatmentsLoading: boolean;
  plansError: string | null;
  treatmentsError: string | null;
  onPlanChange: (value: string) => void;
  onTreatmentChange: (value: string) => void;
  onTreatmentSearchChange: (value: string) => void;
  onSessionChange: (value: string) => void;
  onRetryPlans: () => void;
  onRetryTreatments: () => void;
  onAddSessions: (patientTreatmentPlanId: number) => void;
}) {
  const { errors } = useFormState({
    control,
    name: [
      'selectionMode',
      'patientTreatmentPlanId',
      'patientTreatmentPlanSessionId',
      'treatmentId',
      'totalSessions',
    ],
  });
  const selectedDurationUnknown =
    selectedSession !== null &&
    (selectedSession.duration === null ||
      selectedSession.setupMinutes === null ||
      selectedSession.cleaningMinutes === null);

  return (
    <Card>
      <CardHeader className="border-b">
        <div className="flex items-start gap-3">
          <span className="bg-procedure/10 text-procedure flex size-9 shrink-0 items-center justify-center rounded-lg">
            <PiClipboardTextLight className="size-4" />
          </span>
          <div>
            <CardTitle>Treatment & Session</CardTitle>
            <p className="text-muted-foreground mt-1 text-xs">
              {isProvisional
                ? 'Choose a catalogue Treatment for the new Provisional Patient.'
                : patient
                  ? `Search current Plans or Treatment masters for ${patient.name} · ${patient.mrn}`
                  : 'Select a Registered Patient to load their current Treatment Plans.'}
            </p>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {plansError ? (
          <LoadError
            message={plansError}
            subject="Patient Treatment Plans"
            onRetry={onRetryPlans}
          />
        ) : state === 'AWAITING_PATIENT' ? (
          <p className="text-muted-foreground text-sm">
            Select a Registered Patient to load their current Treatment Plans.
          </p>
        ) : (
          <SkeletonCrossfade isLoading={state === 'LOADING'} skeleton={<PlanLoadingSkeleton />}>
            {state === 'PLANS' || state === 'CONFLICT' ? (
              <PlanSelection
                control={control}
                plans={plans}
                treatments={treatments}
                canAssignTreatment={canAssignTreatment}
                selectedTreatment={selectedTreatment}
                selectedSession={selectedSession}
                search={treatmentSearch}
                isLoading={isTreatmentsLoading}
                error={treatmentsError}
                onPlanChange={onPlanChange}
                onTreatmentChange={onTreatmentChange}
                onSearchChange={onTreatmentSearchChange}
                onSessionChange={onSessionChange}
                onRetry={onRetryTreatments}
                onAddSessions={onAddSessions}
                planError={errors.patientTreatmentPlanId}
                treatmentError={errors.treatmentId}
                sessionError={errors.patientTreatmentPlanSessionId}
              />
            ) : state === 'CATALOGUE_FORBIDDEN' ? (
              <Alert className="border-warning/25 bg-warning/5">
                <CiWarning className="text-warning size-4" />
                <AlertTitle>No Current Treatment Plan</AlertTitle>
                <AlertDescription>
                  You do not have permission to assign a catalogue Treatment to this Patient.
                </AlertDescription>
              </Alert>
            ) : (
              <CatalogueSelection
                control={control}
                isProvisional={isProvisional}
                treatments={treatments}
                selectedTreatment={selectedTreatment}
                selectedSession={selectedSession}
                search={treatmentSearch}
                isLoading={isTreatmentsLoading}
                error={treatmentsError}
                treatmentError={errors.treatmentId}
                onTreatmentChange={onTreatmentChange}
                onSearchChange={onTreatmentSearchChange}
                onRetry={onRetryTreatments}
              />
            )}
          </SkeletonCrossfade>
        )}

        {state === 'CONFLICT' && selectedTreatment?.selectionMode !== 'CATALOGUE' ? (
          <Alert className="border-warning/25 bg-warning/5">
            <CiWarning className="text-warning size-4" />
            <AlertTitle>No Bookable Session</AlertTitle>
            <AlertDescription>
              This Patient has a current Treatment Plan, but every Session is completed or reserved
              by another Appointment.{' '}
              {canAssignTreatment
                ? 'Add Sessions, choose another current Plan, or search for a Treatment master.'
                : 'Choose another current Plan or search for a Treatment master.'}
            </AlertDescription>
          </Alert>
        ) : null}

        {(state === 'PLANS' || state === 'CONFLICT') &&
        selectedTreatment?.selectionMode === 'EXISTING_PLAN' &&
        !selectedSession ? (
          <Alert className="border-warning/25 bg-warning/5">
            <CiCircleInfo className="size-4" />
            <AlertTitle>No Bookable Session In This Plan</AlertTitle>
            <AlertDescription>
              {canAssignTreatment
                ? 'Add Sessions or choose another current Plan. '
                : 'Choose another current Plan. '}
              Completed and reserved Sessions remain visible for context.
            </AlertDescription>
          </Alert>
        ) : null}

        {(state === 'PLANS' || state === 'CONFLICT') && selectedDurationUnknown ? (
          <Alert className="border-warning/25 bg-warning/5">
            <CiCircleInfo className="size-4" />
            <AlertTitle>Session Duration Not Configured</AlertTitle>
            <AlertDescription>
              Enter the Procedure end time manually. Choose the Room from the available Room list.
            </AlertDescription>
          </Alert>
        ) : null}

        <FieldError errors={[errors.selectionMode]} />
      </CardContent>
    </Card>
  );
}

export function PlanSelection({
  control,
  plans,
  treatments,
  canAssignTreatment,
  selectedTreatment,
  selectedSession,
  search,
  isLoading,
  error,
  onPlanChange,
  onTreatmentChange,
  onSearchChange,
  onSessionChange,
  onRetry,
  onAddSessions,
  planError,
  treatmentError,
  sessionError,
}: {
  control: Control<BookAppointmentFormValues>;
  plans: BookingTreatment[];
  treatments: BookingTreatment[];
  canAssignTreatment: boolean;
  selectedTreatment: BookingTreatment | null;
  selectedSession: BookingSession | null;
  search: string;
  isLoading: boolean;
  error: string | null;
  onPlanChange: (value: string) => void;
  onTreatmentChange: (value: string) => void;
  onSearchChange: (value: string) => void;
  onSessionChange: (value: string) => void;
  onRetry: () => void;
  onAddSessions: (patientTreatmentPlanId: number) => void;
  planError?: FormFieldError;
  treatmentError?: FormFieldError;
  sessionError?: FormFieldError;
}) {
  const timeZone = useTenantTimeZone();
  const [inspectedSessionId, setInspectedSessionId] = useState<string | null>(null);
  const inspectedSession = selectedTreatment?.sessions.find(
    (session) => session.id === inspectedSessionId
  );
  const sessionForDetails = inspectedSession ?? selectedSession;
  const options = canAssignTreatment ? [...plans, ...treatments] : plans;

  function changeSelection(treatment: BookingTreatment | null) {
    setInspectedSessionId(null);
    if (!treatment) {
      if (selectedTreatment?.selectionMode === 'CATALOGUE') onTreatmentChange('');
      else onPlanChange('');
      return;
    }
    if (treatment.selectionMode === 'EXISTING_PLAN') {
      onPlanChange(String(treatment.patientTreatmentPlanId));
    } else {
      onTreatmentChange(String(treatment.treatmentId));
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-muted-foreground text-sm">
        Choose a current Treatment Plan or search the Treatment masters to assign a new Plan.
      </p>
      <Field>
        <FieldLabel htmlFor="patient-treatment-selection">
          Treatment <RequiredMark />
        </FieldLabel>
        <Combobox<BookingTreatment>
          items={options}
          value={selectedTreatment}
          itemToStringLabel={(item) => `${item.name} · ${item.code}`}
          itemToStringValue={(item) =>
            item.selectionMode === 'EXISTING_PLAN'
              ? `plan-${item.patientTreatmentPlanId}`
              : `master-${item.treatmentId}`
          }
          onValueChange={changeSelection}
          onInputValueChange={onSearchChange}
        >
          <ComboboxInput
            id="patient-treatment-selection"
            className="w-full"
            placeholder="Search current Plans or Treatment masters"
            aria-invalid={Boolean(planError ?? treatmentError)}
            aria-required="true"
            showClear
          />
          <ComboboxContent>
            <ComboboxEmpty>
              {isLoading ? 'Searching Treatments…' : 'No Treatments found.'}
            </ComboboxEmpty>
            <ComboboxList>
              {options.map((treatment) => (
                <ComboboxItem key={`${treatment.selectionMode}-${treatment.id}`} value={treatment}>
                  <span className="flex w-full min-w-0 items-center justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{treatment.name}</span>
                      <span className="text-muted-foreground block truncate font-mono text-xs">
                        {treatment.code}
                      </span>
                    </span>
                    <BookingStatusBadge
                      tone={treatment.selectionMode === 'EXISTING_PLAN' ? 'selected' : 'neutral'}
                    >
                      {treatment.selectionMode === 'EXISTING_PLAN'
                        ? 'Current Plan'
                        : 'Treatment Master'}
                    </BookingStatusBadge>
                  </span>
                </ComboboxItem>
              ))}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
        <p className="text-muted-foreground text-xs" aria-live="polite">
          {isLoading
            ? `Searching${search ? ` for “${search}”` : ''}…`
            : canAssignTreatment
              ? 'Showing current Plans and up to 999 matching Treatment masters.'
              : 'Showing current Treatment Plans.'}
        </p>
        <FieldError errors={[planError, treatmentError]} />
      </Field>

      {error ? <LoadError message={error} subject="Treatment masters" onRetry={onRetry} /> : null}

      {selectedTreatment?.selectionMode === 'CATALOGUE' &&
      selectedTreatment.sessionStructure === 'REPEATABLE' ? (
        <Controller
          control={control}
          name="totalSessions"
          render={({ field, fieldState }) => (
            <Field>
              <FieldLabel htmlFor="total-sessions">
                Total Sessions <RequiredMark />
              </FieldLabel>
              <Input
                {...field}
                id="total-sessions"
                type="number"
                min={1}
                step={1}
                inputMode="numeric"
                aria-required="true"
                aria-invalid={fieldState.invalid}
              />
              <p className="text-muted-foreground text-xs">
                Repeatable Treatments use the same Session template for the prescribed count.
              </p>
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
      ) : null}

      {selectedTreatment ? (
        <Field>
          <FieldLabel>
            Session <RequiredMark />
          </FieldLabel>
          <div
            className="grid gap-2 sm:grid-cols-2"
            role="group"
            aria-label="Select Session"
            data-invalid={Boolean(sessionError)}
          >
            {selectedTreatment.sessions.map((session) => {
              const displayLabel = formatPatientTreatmentPlanSessionDisplayLabel(
                session.label,
                session.sessionNumber,
                selectedTreatment.plannedSessions
              );

              return (
                <Button
                  key={session.id}
                  type="button"
                  variant="outline"
                  aria-pressed={sessionForDetails?.id === session.id}
                  aria-label={
                    session.isBookable
                      ? `Select ${displayLabel}`
                      : `View details for ${displayLabel}, ${session.unavailableReason}`
                  }
                  onClick={() => {
                    setInspectedSessionId(session.id);
                    if (session.isBookable) onSessionChange(session.id);
                  }}
                  className={cn(
                    'flex h-auto min-h-14 w-full min-w-0 flex-col items-start gap-2 px-3 py-2 text-left whitespace-normal',
                    sessionForDetails?.id === session.id &&
                      'border-primary bg-primary/5 ring-primary/15 ring-2'
                  )}
                >
                  <span className="w-full min-w-0">
                    <span className="block truncate font-medium">{displayLabel}</span>
                    <span className="text-muted-foreground mt-1 block truncate text-xs">
                      {session.procedure}
                    </span>
                    {session.reservedAppointment ? (
                      <span className="text-warning mt-1 block text-xs leading-snug font-medium break-words">
                        Booked: {formatBookedSessionDate(session.reservedAppointment.slotDate)} ·{' '}
                        {session.reservedAppointment.startTime ?? 'Time not recorded'}–
                        {session.reservedAppointment.endTime ?? 'Time not recorded'}
                      </span>
                    ) : session.unavailableReason === 'Completed' && session.completedAt ? (
                      <span className="text-muted-foreground mt-1 block text-xs leading-snug font-medium break-words">
                        Completed: {formatCompletedSessionDateTime(session.completedAt, timeZone)}
                      </span>
                    ) : null}
                  </span>
                  <BookingStatusBadge
                    tone={
                      session.isBookable
                        ? selectedSession?.id === session.id
                          ? 'selected'
                          : 'success'
                        : session.unavailableReason === 'Completed'
                          ? 'neutral'
                          : 'warning'
                    }
                  >
                    {session.isBookable
                      ? sessionForDetails?.id === session.id
                        ? 'Selected'
                        : 'Available'
                      : session.unavailableReason}
                  </BookingStatusBadge>
                </Button>
              );
            })}
            {canAssignTreatment &&
            selectedTreatment.selectionMode === 'EXISTING_PLAN' &&
            selectedTreatment.patientTreatmentPlanId !== null ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => onAddSessions(Number(selectedTreatment.patientTreatmentPlanId))}
                className="border-primary/30 bg-primary/5 text-primary hover:bg-primary/10 flex h-auto min-h-14 w-full min-w-0 flex-col items-start gap-2 px-3 py-2 text-left whitespace-normal"
              >
                <span className="flex items-center gap-2 font-medium">
                  <PiPlusLight className="size-4" /> Add Sessions
                </span>
                <span className="text-muted-foreground text-xs">Extend this Treatment Plan</span>
              </Button>
            ) : null}
          </div>
          <FieldError errors={[sessionError]} />
        </Field>
      ) : null}
      {sessionForDetails ? <SessionDetails session={sessionForDetails} /> : null}
    </div>
  );
}

export function CatalogueSelection({
  control,
  isProvisional,
  treatments,
  selectedTreatment,
  selectedSession,
  search,
  isLoading,
  error,
  treatmentError,
  onTreatmentChange,
  onSearchChange,
  onRetry,
}: {
  control: Control<BookAppointmentFormValues>;
  isProvisional: boolean;
  treatments: BookingTreatment[];
  selectedTreatment: BookingTreatment | null;
  selectedSession: BookingSession | null;
  search: string;
  isLoading: boolean;
  error: string | null;
  treatmentError?: FormFieldError;
  onTreatmentChange: (value: string) => void;
  onSearchChange: (value: string) => void;
  onRetry: () => void;
}) {
  if (error) return <LoadError message={error} subject="Treatments" onRetry={onRetry} />;

  const durationUnknown =
    selectedSession !== null &&
    (selectedSession.duration === null ||
      selectedSession.setupMinutes === null ||
      selectedSession.cleaningMinutes === null);

  return (
    <div className="space-y-4">
      <p className="text-muted-foreground text-sm">
        {isProvisional
          ? 'Search the catalogue to assign a Treatment while booking this Provisional Patient.'
          : 'No current Patient Treatment Plan. Search the catalogue to assign one while booking.'}
      </p>
      <Field>
        <FieldLabel htmlFor="treatment-catalogue">
          Treatment <RequiredMark />
        </FieldLabel>
        <Combobox<BookingTreatment>
          items={treatments}
          value={selectedTreatment}
          itemToStringLabel={(item) => `${item.name} · ${item.code}`}
          itemToStringValue={(item) => String(item.treatmentId)}
          onValueChange={(item) => onTreatmentChange(item ? String(item.treatmentId) : '')}
          onInputValueChange={onSearchChange}
        >
          <ComboboxInput
            id="treatment-catalogue"
            className="w-full"
            placeholder="Search Treatment name or code"
            aria-invalid={Boolean(treatmentError)}
            aria-required="true"
            showClear
          />
          <ComboboxContent>
            <ComboboxEmpty>
              {isLoading ? 'Searching Treatments…' : 'No Treatments found.'}
            </ComboboxEmpty>
            <ComboboxList>
              {treatments.map((treatment) => (
                <ComboboxItem key={treatment.id} value={treatment}>
                  <span>
                    <span className="block font-medium">{treatment.name}</span>
                    <span className="text-muted-foreground block font-mono text-xs">
                      {treatment.code}
                    </span>
                  </span>
                </ComboboxItem>
              ))}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
        <p className="text-muted-foreground text-xs" aria-live="polite">
          {isLoading
            ? `Searching${search ? ` for “${search}”` : ''}…`
            : 'Showing up to 999 matching Treatments.'}
        </p>
        <FieldError errors={[treatmentError]} />
      </Field>

      {selectedTreatment?.sessionStructure === 'REPEATABLE' ? (
        <Controller
          control={control}
          name="totalSessions"
          render={({ field, fieldState }) => (
            <Field>
              <FieldLabel htmlFor="total-sessions">
                Total Sessions <RequiredMark />
              </FieldLabel>
              <Input
                {...field}
                id="total-sessions"
                type="number"
                min={1}
                step={1}
                inputMode="numeric"
                aria-required="true"
                aria-invalid={fieldState.invalid}
              />
              <p className="text-muted-foreground text-xs">
                Repeatable Treatments use the same Session template for the prescribed count.
              </p>
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
      ) : selectedTreatment ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <BookingStatusBadge tone="neutral">Sequenced</BookingStatusBadge>
          <span className="text-muted-foreground">
            {selectedTreatment.plannedSessions} fixed Sessions
          </span>
        </div>
      ) : null}

      {durationUnknown ? (
        <Alert className="border-warning/25 bg-warning/5">
          <CiCircleInfo className="size-4" />
          <AlertTitle>Session Duration Not Configured</AlertTitle>
          <AlertDescription>
            Enter the Procedure end time manually. Choose the Room from the available Room list.
          </AlertDescription>
        </Alert>
      ) : null}

      {selectedSession ? <SessionDetails session={selectedSession} /> : null}
    </div>
  );
}

function SessionDetails({ session }: { session: BookingSession }) {
  const timeZone = useTenantTimeZone();
  const buffer =
    session.setupMinutes === null || session.cleaningMinutes === null
      ? null
      : session.setupMinutes + session.cleaningMinutes;
  const total = session.duration === null || buffer === null ? null : session.duration + buffer;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="min-w-0 font-medium break-words">{session.procedure}</span>
        <span className="flex flex-wrap items-center gap-2">
          {!session.isBookable ? (
            <BookingStatusBadge
              tone={session.unavailableReason === 'Completed' ? 'neutral' : 'warning'}
            >
              {session.unavailableReason}
            </BookingStatusBadge>
          ) : null}
          <span className="text-muted-foreground">
            {total === null
              ? 'Duration not configured'
              : `${total} min reserved · includes setup & cleaning`}
          </span>
        </span>
      </div>
      <Collapsible>
        <CollapsibleTrigger asChild>
          <Button type="button" variant="ghost" size="sm">
            Session details · preparation & equipment
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="space-y-2 rounded-lg border p-3">
          <p className="text-sm">{session.preparation || 'No preparation recorded.'}</p>
          <p className="text-muted-foreground text-xs">
            Equipment: {session.equipment || 'Not recorded'}
          </p>
          <p className="text-muted-foreground text-xs">
            {session.duration === null
              ? 'Duration not configured'
              : `${session.duration} min Treatment`}
            {' · '}
            {buffer === null ? 'Buffer not configured' : `${buffer} min buffer`}
          </p>
          <p className="text-muted-foreground text-xs">
            Room: {session.roomType || 'Not recorded'} · Skill:{' '}
            {session.therapistSkill || 'Not recorded'}
          </p>
          {session.reservedAppointment ? (
            <p className="text-muted-foreground text-xs">
              Booked Appointment:{' '}
              <span className="font-mono">{session.reservedAppointment.bookingNumber}</span> ·{' '}
              {formatBookedSessionDate(session.reservedAppointment.slotDate)} ·{' '}
              {session.reservedAppointment.startTime ?? 'Time not recorded'}–
              {session.reservedAppointment.endTime ?? 'Time not recorded'}
            </p>
          ) : session.unavailableReason === 'Completed' && session.completedAt ? (
            <p className="text-muted-foreground text-xs">
              Completed: {formatCompletedSessionDateTime(session.completedAt, timeZone)}
            </p>
          ) : null}
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}

function formatBookedSessionDate(slotDate: string) {
  const [year, month, day] = slotDate.split('-');
  return year && month && day ? `${day}-${month}-${year}` : slotDate;
}

function formatCompletedSessionDateTime(completedAt: Date | string, timeZone: string) {
  const date = new Date(completedAt);
  if (Number.isNaN(date.getTime())) return 'Date and time not recorded';

  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone,
  })
    .format(date)
    .replace(',', ' ·');
}

function LoadError({
  message,
  subject,
  onRetry,
}: {
  message: string;
  subject: string;
  onRetry: () => void;
}) {
  return (
    <Alert variant="destructive" role="alert">
      <CiWarning className="size-4" />
      <AlertTitle>{subject} Could Not Be Loaded</AlertTitle>
      <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
        <span>{message}</span>
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          <PiArrowsClockwiseLight className="size-3.5" /> Retry
        </Button>
      </AlertDescription>
    </Alert>
  );
}

// Mirrors what the Plans load into: the intro line, then the Treatment field (label,
// combobox and helper line). The Session grid only appears once a Treatment is chosen.
function PlanLoadingSkeleton() {
  return (
    <div className="space-y-4" aria-label="Loading Patient Treatment Plans">
      <Skeleton className="h-4 w-full max-w-md" />
      <div className="flex flex-col gap-2">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-3 w-64 max-w-full" />
      </div>
    </div>
  );
}

function RequiredMark() {
  return (
    <span aria-hidden="true" className="text-destructive">
      *
    </span>
  );
}
