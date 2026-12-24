'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';

import { parseApiError } from '@/app/queries/api-error';
import { patientTreatmentPlansBaseKey } from '@/app/queries/patient-treatment-plans/usePatientTreatmentPlans';
import { appointmentsBaseKey } from './useAppointments';
import { doctorSlotsBaseKey } from './useDoctorSlots';

type DeleteAppointmentVariables = { patientId: number; appointmentId: number };

async function deleteAppointment({ appointmentId }: DeleteAppointmentVariables): Promise<void> {
  const response = await fetch(`/api/v1/appointments/${appointmentId}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  });

  if (!response.ok) {
    throw await parseApiError(response, 'Could not delete the Appointment');
  }
}

export function useDeleteAppointment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: deleteAppointment,
    onSettled: (_data, _error, { patientId }) => {
      // The booked Doctor Slots and Patient Treatment Plan Session are free again.
      void queryClient.invalidateQueries({ queryKey: appointmentsBaseKey });
      void queryClient.invalidateQueries({ queryKey: doctorSlotsBaseKey });
      void queryClient.invalidateQueries({ queryKey: patientTreatmentPlansBaseKey(patientId) });
    },
  });
}
