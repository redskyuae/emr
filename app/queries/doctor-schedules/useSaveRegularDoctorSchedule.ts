'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';

import type {
  SaveRegularDoctorScheduleRequest,
  SaveRegularDoctorScheduleResponse,
} from '@/app/api/v1/doctor-schedules/regular/types';
import { parseApiError } from '@/app/queries/api-error';

import { invalidateDoctorRoster } from './invalidateDoctorRoster';

async function saveRegularDoctorSchedule(
  request: SaveRegularDoctorScheduleRequest
): Promise<SaveRegularDoctorScheduleResponse> {
  const response = await fetch('/api/v1/doctor-schedules/regular', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(request),
  });

  if (!response.ok) {
    throw await parseApiError(response, 'Could not save Regular Schedule');
  }

  return response.json() as Promise<SaveRegularDoctorScheduleResponse>;
}

export function useSaveRegularDoctorSchedule() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: saveRegularDoctorSchedule,
    onSuccess: () => invalidateDoctorRoster(queryClient),
  });
}
