import type { QueryClient } from '@tanstack/react-query';

import { doctorSlotsBaseKey } from '@/app/queries/appointments/useDoctorSlots';

import { doctorCustomSchedulesBaseKey } from './useDoctorCustomSchedules';
import { doctorSchedulesBaseKey } from './useDoctorSchedules';

/** Any schedule change moves the roster, the Appointments to reschedule and the slots on offer. */
export async function invalidateDoctorRoster(queryClient: QueryClient) {
  await Promise.all(
    [doctorSchedulesBaseKey, doctorCustomSchedulesBaseKey, doctorSlotsBaseKey].map((queryKey) =>
      queryClient.invalidateQueries({ queryKey })
    )
  );
}
