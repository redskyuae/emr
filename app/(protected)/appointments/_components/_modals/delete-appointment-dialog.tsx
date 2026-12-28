'use client';

import { useState } from 'react';
import { CiWarning } from 'react-icons/ci';
import { toast } from 'sonner';

import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';
import { getApiErrorMessage } from '@/app/queries/api-error';
import { useDeleteAppointment } from '@/app/queries/appointments/useDeleteAppointment';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { canCancelAppointment } from '../../_utils/appointment-cancellation';

export function DeleteAppointmentDialog({
  appointment,
  onClose,
}: {
  appointment: Appointment;
  onClose: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const deleteAppointment = useDeleteAppointment();
  const isDeleting = deleteAppointment.isPending;

  async function confirmDeletion() {
    setError(null);

    try {
      await deleteAppointment.mutateAsync({
        appointmentId: appointment.id,
        patientId: appointment.patient.id,
      });
      toast.success(`${appointment.bookingNumber} deleted.`);
      onClose();
    } catch (cause) {
      setError(getApiErrorMessage(cause));
    }
  }

  return (
    <AlertDialog open onOpenChange={(open) => !open && !isDeleting && onClose()}>
      <AlertDialogContent className="shadow-fluent-64">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {appointment.bookingNumber}?</AlertDialogTitle>
          <AlertDialogDescription>
            {appointment.patient.firstName} {appointment.patient.lastName} · MRN{' '}
            {appointment.patient.mrn} · {appointment.slotDate}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <Alert>
          <CiWarning className="size-4" />
          <AlertTitle>This cannot be undone</AlertTitle>
          <AlertDescription>
            The Appointment is removed from every list and from the Patient&apos;s history, and its
            time becomes free.
            {canCancelAppointment(appointment.appointmentStatus.category)
              ? ' To keep a record of it, cancel it instead.'
              : ''}
          </AlertDescription>
        </Alert>

        {error ? (
          <Alert variant="destructive">
            <CiWarning className="size-4" />
            <AlertTitle>Could not delete the Appointment</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}

        <AlertDialogFooter>
          <AlertDialogCancel type="button" disabled={isDeleting}>
            Keep Appointment
          </AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            disabled={isDeleting}
            aria-busy={isDeleting}
            onClick={() => void confirmDeletion()}
          >
            {isDeleting ? 'Deleting…' : 'Delete Appointment'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
