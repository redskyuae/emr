'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';

import type {
  UpdateAppointmentRequest,
  UpdateAppointmentResponse,
} from '@/app/api/v1/appointments/[id]/types';
import { parseApiError } from '@/app/queries/api-error';
import { appointmentsBaseKey } from './useAppointments';

type UpdateAppointmentVariables = {
  appointmentId: number;
  request: UpdateAppointmentRequest;
};

async function updateAppointment({
  appointmentId,
  request,
}: UpdateAppointmentVariables): Promise<UpdateAppointmentResponse> {
  const response = await fetch(`/api/v1/appointments/${appointmentId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(request),
  });

  if (!response.ok) {
    throw await parseApiError(response, 'Could not save the Appointment');
  }

  return response.json() as Promise<UpdateAppointmentResponse>;
}

export function useUpdateAppointment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: updateAppointment,
    // Covers the lists, each Appointment's details and the Procedure resource availability.
    onSettled: () => void queryClient.invalidateQueries({ queryKey: appointmentsBaseKey }),
  });
}
