'use client';

import { CiCircleAlert } from 'react-icons/ci';
import { PiArrowsClockwiseLight } from 'react-icons/pi';
import { Controller, type Control } from 'react-hook-form';

import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';
import { getApiErrorMessage } from '@/app/queries/api-error';
import { useAppointmentReasonsQuery } from '@/app/queries/appointment-masters/reasons/useAppointmentReasons';
import { useAppointmentTypesQuery } from '@/app/queries/appointment-masters/types/useAppointmentTypes';
import { useAppointmentModesQuery } from '@/app/queries/appointment-masters/useAppointmentModes';
import { useProcedureResourceAvailabilityQuery } from '@/app/queries/appointments/useProcedureResourceAvailability';
import { useDoctorsQuery } from '@/app/queries/doctors/useDoctors';
import { useRoomsQuery } from '@/app/queries/rooms/useRooms';
import { SkeletonCrossfade } from '@/components/app/skeleton-crossfade';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { NO_DOCTOR, type EditAppointmentFormValues } from '../_utils/edit-appointment-form-schema';
import {
  getEditRoomOptions,
  withCurrentOption,
  type EditAppointmentOption,
} from '../_utils/edit-appointment-options';

const LOOKUP_PARAMS = { page: 1, limit: 999 };

type LookupQuery = {
  error: Error | null;
  isError: boolean;
  isLoading: boolean;
  refetch: () => unknown;
};

type EditFieldsProps = {
  control: Control<EditAppointmentFormValues>;
  disabled: boolean;
  appointment: Appointment;
};

export function EditConsultationFields({ control, disabled, appointment }: EditFieldsProps) {
  const modesQuery = useAppointmentModesQuery(LOOKUP_PARAMS);
  const typesQuery = useAppointmentTypesQuery(LOOKUP_PARAMS);
  const reasonsQuery = useAppointmentReasonsQuery(LOOKUP_PARAMS);

  return (
    <>
      <LookupError queries={[modesQuery, typesQuery, reasonsQuery]} />
      <LookupField
        control={control}
        name="appointmentModeId"
        label="Appointment Mode"
        placeholder="Select Mode"
        disabled={disabled}
        isLoading={modesQuery.isLoading}
        options={withCurrentOption(modesQuery.data?.data ?? [], appointment.appointmentMode)}
      />
      <LookupField
        control={control}
        name="appointmentTypeId"
        label="Appointment Type"
        placeholder="Select Type"
        disabled={disabled}
        isLoading={typesQuery.isLoading}
        options={withCurrentOption(typesQuery.data?.data ?? [], appointment.appointmentType)}
      />
      <LookupField
        control={control}
        name="appointmentReasonId"
        label="Appointment Reason"
        placeholder="Select Reason"
        disabled={disabled}
        isLoading={reasonsQuery.isLoading}
        options={withCurrentOption(reasonsQuery.data?.data ?? [], appointment.appointmentReason)}
      />
    </>
  );
}

export function EditProcedureFields({ control, disabled, appointment }: EditFieldsProps) {
  const doctorsQuery = useDoctorsQuery({ ...LOOKUP_PARAMS, status: 'active' });
  const roomsQuery = useRoomsQuery(LOOKUP_PARAMS);
  const availabilityQuery = useProcedureResourceAvailabilityQuery(
    {
      slotDate: appointment.slotDate,
      endTime: appointment.endTime ?? '',
      startTime: appointment.startTime ?? '',
    },
    { enabled: Boolean(appointment.startTime && appointment.endTime) }
  );

  return (
    <>
      <LookupError queries={[doctorsQuery, roomsQuery, availabilityQuery]} />
      <LookupField
        control={control}
        name="roomId"
        label="Room"
        placeholder="Select Room"
        disabled={disabled}
        isLoading={roomsQuery.isLoading || availabilityQuery.isLoading}
        options={getEditRoomOptions(
          roomsQuery.data?.data ?? [],
          availabilityQuery.data?.roomIds ?? [],
          appointment.roomId
        )}
      />
      <LookupField
        control={control}
        name="doctorId"
        label="Doctor"
        emptyOption={{ value: NO_DOCTOR, label: 'N/A' }}
        disabled={disabled}
        isLoading={doctorsQuery.isLoading}
        options={withCurrentOption(doctorsQuery.data?.data ?? [], appointment.doctor)}
      />
    </>
  );
}

function LookupError({ queries }: { queries: LookupQuery[] }) {
  const failed = queries.filter((query) => query.isError);

  if (failed.length === 0) return null;

  return (
    <Alert variant="destructive">
      <CiCircleAlert className="size-4" />
      <AlertTitle>Could not load every option</AlertTitle>
      <AlertDescription>
        <p>{getApiErrorMessage(failed[0].error)}</p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="mt-2"
          onClick={() => failed.forEach((query) => void query.refetch())}
        >
          <PiArrowsClockwiseLight className="size-4" aria-hidden="true" />
          Retry
        </Button>
      </AlertDescription>
    </Alert>
  );
}

function LookupField({
  control,
  name,
  label,
  options,
  disabled,
  isLoading,
  ...choice
}: {
  control: Control<EditAppointmentFormValues>;
  name: 'roomId' | 'doctorId' | 'appointmentModeId' | 'appointmentTypeId' | 'appointmentReasonId';
  label: string;
  options: EditAppointmentOption[];
  disabled: boolean;
  isLoading: boolean;
} & (
  | { placeholder: string; emptyOption?: never }
  // A field the API accepts as null: no asterisk, and its "none" choice is a real option.
  | { placeholder?: never; emptyOption: { value: string; label: string } }
)) {
  const id = `edit-appointment-${name}`;
  const required = choice.emptyOption === undefined;

  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <Field data-invalid={fieldState.invalid}>
          <FieldLabel htmlFor={id}>
            {label}
            {required ? (
              <span aria-hidden="true" className="text-destructive">
                {' '}
                *
              </span>
            ) : null}
          </FieldLabel>
          <SkeletonCrossfade
            isLoading={isLoading}
            skeleton={<Skeleton className="h-10 w-full rounded-lg" />}
          >
            <NativeSelect
              id={id}
              {...field}
              disabled={disabled}
              className="w-full"
              aria-required={required}
              aria-invalid={fieldState.invalid}
            >
              <NativeSelectOption value={choice.emptyOption?.value ?? ''}>
                {choice.emptyOption?.label ?? choice.placeholder}
              </NativeSelectOption>
              {options.map((option) => (
                <NativeSelectOption
                  key={option.id}
                  value={String(option.id)}
                  disabled={option.disabled}
                >
                  {option.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </SkeletonCrossfade>
          <FieldError errors={[fieldState.error]} />
        </Field>
      )}
    />
  );
}
