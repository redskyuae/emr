import { useDoctorScheduleAppointmentsQuery } from '@/app/queries/doctor-schedules/useDoctorScheduleAppointments';

function noteFor({
  isFailed,
  isChecking,
  canSeeAppointments,
}: {
  isFailed: boolean;
  isChecking: boolean;
  canSeeAppointments: boolean;
}) {
  if (!canSeeAppointments) {
    return 'You cannot see Appointments, so Patients already booked on these dates are not listed.';
  }

  if (isChecking) {
    return 'Checking booked Appointments...';
  }

  return isFailed
    ? 'Booked Appointments could not be checked. Look at the list on the roster after saving.'
    : null;
}

/**
 * The Appointments booked in the period a schedule change covers. While `isChecking`, the answer for
 * this period is still on its way, so saving waits: staff must see which Patients need to move.
 */
export function useBookedAppointments(
  period: { fromDate: string; toDate: string },
  { isReady, canSeeAppointments }: { isReady: boolean; canSeeAppointments: boolean }
) {
  const enabled = isReady && canSeeAppointments;
  const query = useDoctorScheduleAppointmentsQuery(period, { enabled });
  // Placeholder data belongs to the period chosen before this one.
  const isUnanswered = enabled && (query.isPending || query.isPlaceholderData);
  const isChecking = isUnanswered && query.isFetching;

  return {
    isChecking,
    appointments: query.data ?? [],
    note: noteFor({
      isChecking,
      canSeeAppointments,
      isFailed: query.isError || (isUnanswered && !isChecking),
    }),
  };
}
