'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';

import { parseApiError } from '@/app/queries/api-error';

import { invalidateDoctorRoster } from './invalidateDoctorRoster';

async function deleteDoctorCustomSchedule(id: number): Promise<void> {
  const response = await fetch(`/api/v1/doctor-custom-schedules/${id}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  });

  if (!response.ok) {
    throw await parseApiError(response, 'Could not remove Custom Schedule');
  }
}

export function useDeleteDoctorCustomSchedule() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: deleteDoctorCustomSchedule,
    onSuccess: () => invalidateDoctorRoster(queryClient),
  });
}
