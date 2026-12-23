import { keepPreviousData, useQuery } from '@tanstack/react-query';

import type { DoctorSchedule } from '@/app/api/lib/modules/doctor-schedule/schemas/doctor-schedule-schema';

import { fetchAllPages } from './fetchAllPages';

export const doctorSchedulesBaseKey = ['doctor-schedules'] as const;

/** Every Regular Schedule of the Tenant that is still running on `fromDate` or later. */
export function useDoctorSchedulesQuery(fromDate: string) {
  return useQuery({
    queryKey: [...doctorSchedulesBaseKey, 'list', fromDate],
    queryFn: () =>
      fetchAllPages<DoctorSchedule>(
        '/api/v1/doctor-schedules',
        { fromDate },
        'Could not load Doctor Schedules'
      ),
    placeholderData: keepPreviousData,
  });
}
