'use client';

import { CiTrash, CiWarning } from 'react-icons/ci';
import { toast } from 'sonner';

import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';
import { getApiErrorMessage } from '@/app/queries/api-error';
import { useDeleteAppointment } from '@/app/queries/appointments/useDeleteAppointment';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

export function DeleteAppointmentDialog({
  appointment,
  onClose,
}: {
  appointment: Appointment;
  onClose: () => void;
}) {
  const deleteMutation = useDeleteAppointment();

  async function confirmDelete() {
    try {
      await deleteMutation.mutateAsync({
        patientId: appointment.patient.id,
        appointmentId: appointment.id,
      });
      toast.success(`${appointment.bookingNumber} deleted.`);
      onClose();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    }
  }

  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !deleteMutation.isPending) onClose();
      }}
    >
      <AlertDialogContent className="shadow-fluent-64">
        <AlertDialogHeader>
          <AlertDialogMedia className="text-destructive">
            <CiTrash />
          </AlertDialogMedia>
          <AlertDialogTitle>Delete {appointment.bookingNumber}?</AlertDialogTitle>
          <AlertDialogDescription>
            The Appointment for {appointment.patient.firstName} {appointment.patient.lastName} on{' '}
            {appointment.slotDate} will be removed from every list and its time released. This
            cannot be undone. To keep a record of why it did not happen, cancel it instead.
          </AlertDialogDescription>
        </AlertDialogHeader>

        {deleteMutation.isError ? (
          <Alert variant="destructive">
            <CiWarning className="size-4" />
            <AlertTitle>Could not delete Appointment</AlertTitle>
            <AlertDescription>{getApiErrorMessage(deleteMutation.error)}</AlertDescription>
          </Alert>
        ) : null}

        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleteMutation.isPending}>
            Keep Appointment
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={deleteMutation.isPending}
            aria-busy={deleteMutation.isPending}
            onClick={(event) => {
              event.preventDefault();
              void confirmDelete();
            }}
          >
            {deleteMutation.isPending ? 'Deleting…' : 'Delete Appointment'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
