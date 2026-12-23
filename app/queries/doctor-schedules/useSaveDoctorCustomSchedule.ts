'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';

import type {
  SaveDoctorCustomScheduleRequest,
  SaveDoctorCustomScheduleResponse,
} from '@/app/api/v1/doctor-custom-schedules/types';
import { parseApiError } from '@/app/queries/api-error';

import { invalidateDoctorRoster } from './invalidateDoctorRoster';

/** Creates a Custom Schedule, or replaces the one with `id`. */
async function saveDoctorCustomSchedule({
  id,
  request,
}: {
  id: number | null;
  request: SaveDoctorCustomScheduleRequest;
}): Promise<SaveDoctorCustomScheduleResponse> {
  const path = '/api/v1/doctor-custom-schedules';
  const response = await fetch(id === null ? path : `${path}/${id}`, {
    method: id === null ? 'POST' : 'PUT',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(request),
  });

  if (!response.ok) {
    throw await parseApiError(response, 'Could not save Custom Schedule');
  }

  return response.json() as Promise<SaveDoctorCustomScheduleResponse>;
}

export function useSaveDoctorCustomSchedule() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: saveDoctorCustomSchedule,
    onSuccess: () => invalidateDoctorRoster(queryClient),
  });
}
