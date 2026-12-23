import { keepPreviousData, useQuery } from '@tanstack/react-query';

import type { DoctorCustomSchedule } from '@/app/api/lib/modules/doctor-custom-schedule/schemas/doctor-custom-schedule-schema';

import { fetchAllPages } from './fetchAllPages';

export const doctorCustomSchedulesBaseKey = ['doctor-custom-schedules'] as const;

/** Every Custom Schedule of the Tenant that is still running on `fromDate` or later. */
export function useDoctorCustomSchedulesQuery(fromDate: string) {
  return useQuery({
    queryKey: [...doctorCustomSchedulesBaseKey, 'list', fromDate],
    queryFn: () =>
      fetchAllPages<DoctorCustomSchedule>(
        '/api/v1/doctor-custom-schedules',
        { fromDate },
        'Could not load Custom Schedules'
      ),
    placeholderData: keepPreviousData,
  });
}
