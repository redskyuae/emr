import { keepPreviousData, useQuery } from '@tanstack/react-query';

import type { ListDoctorScheduleAppointmentsResponse } from '@/app/api/v1/doctor-schedules/appointments/types';
import { parseApiError } from '@/app/queries/api-error';

import { doctorSchedulesBaseKey } from './useDoctorSchedules';

type DoctorScheduleAppointmentsFilters = {
  toDate?: string;
  fromDate?: string;
  /** Only those booked at a time their Doctor is no longer on. */
  outsideHours?: boolean;
};

async function fetchDoctorScheduleAppointments({
  toDate,
  fromDate,
  outsideHours,
}: DoctorScheduleAppointmentsFilters): Promise<ListDoctorScheduleAppointmentsResponse> {
  const params = new URLSearchParams();

  if (toDate) params.set('toDate', toDate);
  if (fromDate) params.set('fromDate', fromDate);
  if (outsideHours) params.set('outsideHours', 'true');

  const response = await fetch(`/api/v1/doctor-schedules/appointments?${params}`, {
    credentials: 'same-origin',
  });

  if (!response.ok) {
    throw await parseApiError(response, 'Could not load booked Appointments');
  }

  return response.json() as Promise<ListDoctorScheduleAppointmentsResponse>;
}

/** Consultation Appointments still to be seen. Needs `appointment:read`. */
export function useDoctorScheduleAppointmentsQuery(
  filters: DoctorScheduleAppointmentsFilters,
  options: { enabled: boolean }
) {
  return useQuery({
    ...options,
    queryKey: [...doctorSchedulesBaseKey, 'appointments', filters],
    queryFn: () => fetchDoctorScheduleAppointments(filters),
    placeholderData: keepPreviousData,
    select: (response) => response.data,
  });
}
