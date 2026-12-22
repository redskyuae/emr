import type { ComponentProps, ReactNode } from 'react';
import { CiCircleAlert } from 'react-icons/ci';
import { PiWarningLight } from 'react-icons/pi';

import type { Doctor } from '@/app/api/lib/modules/doctor/schemas/doctor-schema';
import type { DoctorScheduleAppointment } from '@/app/api/lib/modules/doctor-schedule/schemas/doctor-schedule-schema';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import type { DoctorCustomSchedule } from '@/app/api/lib/modules/doctor-custom-schedule/schemas/doctor-custom-schedule-schema';
import type { DoctorSchedule } from '@/app/api/lib/modules/doctor-schedule/schemas/doctor-schedule-schema';

import {
  countOf,
  formatDay,
  formatGaps,
  formatTime,
  type Roster,
  type scheduleImpact,
  type TimeRange,
} from '../_utils/roster-view';

const MAX_LISTED = 5;

/** What both schedule sheets need to know about the roster they change. */
export type ScheduleSheetContext = {
  today: string;
  doctors: Doctor[];
  roster: Roster<DoctorCustomSchedule> & { schedules: DoctorSchedule[] };
  /** Null while cover is not worked out, because fewer than two Doctors are scheduled. */
  coverOpening: TimeRange | null;
  scheduledDoctorIds: number[];
  canSeeAppointments: boolean;
};

export function RequiredMark() {
  return (
    <span aria-hidden="true" className="text-destructive">
      *
    </span>
  );
}

export function FormError({ children }: { children: ReactNode }) {
  return children ? <p className="text-destructive text-xs">{children}</p> : null;
}

export function DoctorField({
  id,
  doctors,
  error,
  ...props
}: Omit<ComponentProps<typeof NativeSelect>, 'size'> & {
  id: string;
  error?: string;
  doctors: Doctor[];
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>
        Doctor <RequiredMark />
      </FieldLabel>
      <NativeSelect
        id={id}
        className="w-full"
        aria-required={true}
        aria-invalid={Boolean(error)}
        {...props}
      >
        <NativeSelectOption value="">Select Doctor</NativeSelectOption>
        {doctors.map((doctor) => (
          <NativeSelectOption key={doctor.id} value={String(doctor.id)}>
            {doctor.name}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <FormError>{error}</FormError>
    </Field>
  );
}

export function RequiredInputField({
  id,
  label,
  error,
  ...props
}: ComponentProps<typeof Input> & { id: string; label: string; error?: string }) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>
        {label} <RequiredMark />
      </FieldLabel>
      <Input id={id} aria-required={true} aria-invalid={Boolean(error)} {...props} />
      <FormError>{error}</FormError>
    </Field>
  );
}

export function ServerErrors({ errors }: { errors: string[] }) {
  return errors.length === 0 ? null : (
    <Alert variant="destructive">
      <CiCircleAlert className="size-4" />
      <AlertTitle>Save failed</AlertTitle>
      <AlertDescription>
        <ul className="list-disc space-y-1 pl-4">
          {errors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}

function ImpactWarning({ title, lines }: { title: string; lines: string[] }) {
  return (
    <div className="border-tone-amber/50 bg-tone-amber/10 flex gap-2.5 rounded-lg border p-3">
      <PiWarningLight className="text-warning mt-0.5 size-4.5 shrink-0" />
      <div className="min-w-0">
        <p className="font-semibold">{title}</p>
        <ul className="text-muted-foreground mt-1 text-sm">
          {lines.slice(0, MAX_LISTED).map((line) => (
            <li key={line}>{line}</li>
          ))}
          {lines.length > MAX_LISTED ? <li>and {lines.length - MAX_LISTED} more</li> : null}
        </ul>
      </div>
    </div>
  );
}

export function ScheduleImpact({
  impact,
  appointmentsNote,
}: {
  impact: ReturnType<typeof scheduleImpact<DoctorScheduleAppointment>>;
  /** Says why booked Appointments could not be checked, when they could not. */
  appointmentsNote: string | null;
}) {
  return (
    <>
      {impact.toReschedule.length > 0 ? (
        <ImpactWarning
          title={`${countOf(impact.toReschedule.length, 'Appointment')} will need rescheduling`}
          lines={impact.toReschedule.map(
            ({ patientName, bookingNumber, slotDate, startTime }) =>
              `${patientName} (${bookingNumber}), ${formatDay(slotDate)} at ${formatTime(startTime)}`
          )}
        />
      ) : null}
      {impact.lessCover.length > 0 ? (
        <ImpactWarning
          title="No Doctor on for part of the day"
          lines={impact.lessCover.map(
            ({ date, gaps }) => `${formatDay(date)}, ${formatGaps(gaps)}`
          )}
        />
      ) : null}
      {appointmentsNote ? (
        <p className="text-muted-foreground text-sm">{appointmentsNote}</p>
      ) : null}
    </>
  );
}

export function appointmentsNoteFor(canSeeAppointments: boolean, isError: boolean) {
  if (!canSeeAppointments) {
    return 'You cannot see Appointments, so Patients already booked on these dates are not listed.';
  }

  return isError
    ? 'Booked Appointments could not be checked. Look at the list on the roster after saving.'
    : null;
}
