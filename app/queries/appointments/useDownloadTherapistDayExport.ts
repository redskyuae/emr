'use client';

import { useMutation } from '@tanstack/react-query';

import type { DownloadTherapistDayExportRequest } from '@/app/api/v1/appointments/therapist-day/export/types';
import { parseApiError } from '@/app/queries/api-error';

function filenameFromResponse(response: Response, request: DownloadTherapistDayExportRequest) {
  const disposition = response.headers.get('Content-Disposition');
  const match = disposition?.match(/filename="([^"\\/]+)"/i);

  return match?.[1] ?? `therapist-day-schedule.${request.format === 'excel' ? 'xlsx' : 'pdf'}`;
}

async function downloadTherapistDayExport(request: DownloadTherapistDayExportRequest) {
  const searchParams = new URLSearchParams({ format: request.format, slotDate: request.slotDate });

  request.therapistIds?.forEach((therapistId) => {
    searchParams.append('therapistId', String(therapistId));
  });

  const response = await fetch(
    `/api/v1/appointments/therapist-day/export?${searchParams.toString()}`,
    { credentials: 'same-origin' }
  );

  if (!response.ok) {
    throw await parseApiError(response, 'Could not download the Therapist Day Schedule');
  }

  const url = URL.createObjectURL(await response.blob());
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filenameFromResponse(response, request);
  // Firefox and Safari only download from an attached link, and need the URL past this tick.
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function useDownloadTherapistDayExport() {
  return useMutation({ mutationFn: downloadTherapistDayExport });
}
