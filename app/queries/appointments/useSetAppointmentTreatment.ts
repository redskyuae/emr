'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';

import type {
  SetAppointmentTreatmentRequest,
  SetAppointmentTreatmentResponse,
} from '@/app/api/v1/appointments/[id]/treatment/types';
import { parseApiError } from '@/app/queries/api-error';
import { patientTreatmentPlansBaseKey } from '@/app/queries/patient-treatment-plans/usePatientTreatmentPlans';
import { appointmentsBaseKey } from './useAppointments';

type SetAppointmentTreatmentVariables = {
  patientId: number;
  appointmentId: number;
  request: SetAppointmentTreatmentRequest;
};

async function setAppointmentTreatment({
  appointmentId,
  request,
}: SetAppointmentTreatmentVariables): Promise<SetAppointmentTreatmentResponse> {
  const response = await fetch(`/api/v1/appointments/${appointmentId}/treatment`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(request),
  });

  if (!response.ok) {
    throw await parseApiError(response, 'Could not save the Treatment');
  }

  return response.json() as Promise<SetAppointmentTreatmentResponse>;
}

export function useSetAppointmentTreatment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: setAppointmentTreatment,
    onSettled: (_response, _error, { patientId }) => {
      // Covers the lists and each Appointment's details; a Procedure also changes the Patient's Plans.
      void queryClient.invalidateQueries({ queryKey: appointmentsBaseKey });
      void queryClient.invalidateQueries({ queryKey: patientTreatmentPlansBaseKey(patientId) });
    },
  });
}
