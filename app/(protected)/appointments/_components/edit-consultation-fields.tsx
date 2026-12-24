'use client';

import type { Control } from 'react-hook-form';

import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';
import { useAppointmentReasonsQuery } from '@/app/queries/appointment-masters/reasons/useAppointmentReasons';
import { useAppointmentTypesQuery } from '@/app/queries/appointment-masters/types/useAppointmentTypes';
import { withCurrentOption, type EditAppointmentFormValues } from '../_utils/edit-appointment-form';
import { EditAppointmentSelect } from './edit-appointment-select';

type Reference = { id: number; name: string };

function toOption({ id, name }: Reference) {
  return { value: String(id), label: name };
}

function toOptions(references: Reference[] | undefined, current: Reference | null) {
  return withCurrentOption(
    (references ?? []).map(toOption),
    current ? toOption(current) : { value: '', label: '' }
  );
}

export function EditConsultationFields({
  control,
  disabled,
  appointment,
}: {
  control: Control<EditAppointmentFormValues>;
  disabled: boolean;
  appointment: Appointment;
}) {
  const typesQuery = useAppointmentTypesQuery({ page: 1, limit: 999 });
  const reasonsQuery = useAppointmentReasonsQuery({ page: 1, limit: 999 });

  return (
    <>
      <EditAppointmentSelect
        name="appointmentTypeId"
        label="Appointment Type"
        control={control}
        disabled={disabled}
        options={toOptions(typesQuery.data?.data, appointment.appointmentType)}
      />
      <EditAppointmentSelect
        name="appointmentReasonId"
        label="Appointment Reason"
        control={control}
        disabled={disabled}
        options={toOptions(reasonsQuery.data?.data, appointment.appointmentReason)}
      />
    </>
  );
}
