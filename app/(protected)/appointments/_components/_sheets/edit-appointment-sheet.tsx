'use client';

import Link from 'next/link';
import { zodResolver } from '@hookform/resolvers/zod';
import { CiCircleAlert, CiFloppyDisk } from 'react-icons/ci';
import { Controller, useForm } from 'react-hook-form';
import { toast } from 'sonner';

import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';
import { getApiErrorMessage, getApiErrors } from '@/app/queries/api-error';
import { useUpdateAppointment } from '@/app/queries/appointments/useUpdateAppointment';
import { useHasPermission } from '@/app/queries/identity-access/useCurrentUser';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import {
  editAppointmentFormSchema,
  toEditAppointmentFormValues,
  toUpdateAppointmentRequest,
  type EditAppointmentFormValues,
} from '../../_utils/edit-appointment-form-schema';
import { EditConsultationFields, EditProcedureFields } from '../edit-appointment-fields';

export function EditAppointmentSheet({
  appointment,
  onClose,
}: {
  appointment: Appointment;
  onClose: () => void;
}) {
  const form = useForm<EditAppointmentFormValues>({
    mode: 'onTouched',
    resolver: zodResolver(editAppointmentFormSchema),
    defaultValues: toEditAppointmentFormValues(appointment),
  });
  const updateMutation = useUpdateAppointment();
  const { data: canReschedule } = useHasPermission('appointment:reschedule');
  const isSaving = updateMutation.isPending;
  const serverErrors = getApiErrors(updateMutation.error);
  const PathFields =
    appointment.bookingPath === 'PROCEDURE' ? EditProcedureFields : EditConsultationFields;

  async function save(values: EditAppointmentFormValues) {
    try {
      await updateMutation.mutateAsync({
        appointmentId: appointment.id,
        request: toUpdateAppointmentRequest(values),
      });
      toast.success(`${appointment.bookingNumber} updated.`);
      onClose();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    }
  }

  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open && !isSaving) onClose();
      }}
    >
      <SheetContent className="w-full gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-b p-4 pr-12">
          <SheetTitle>Edit {appointment.bookingNumber}</SheetTitle>
          <SheetDescription>
            {appointment.patient.firstName} {appointment.patient.lastName} · MRN{' '}
            {appointment.patient.mrn}
          </SheetDescription>
        </SheetHeader>

        <form
          onSubmit={form.handleSubmit(save)}
          className="flex flex-1 flex-col overflow-hidden"
          noValidate
        >
          <div className="flex-1 space-y-4 overflow-y-auto p-4">
            {serverErrors.length > 0 ? (
              <Alert variant="destructive">
                <CiCircleAlert className="size-4" />
                <AlertTitle>Could not save the Appointment</AlertTitle>
                <AlertDescription>
                  <ul className="list-disc space-y-1 pl-4">
                    {serverErrors.map((error) => (
                      <li key={error}>{error}</li>
                    ))}
                  </ul>
                </AlertDescription>
              </Alert>
            ) : null}

            <FieldGroup className="gap-4">
              <PathFields control={form.control} disabled={isSaving} appointment={appointment} />

              <Controller
                control={form.control}
                name="remarks"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor="edit-appointment-remarks">Remarks</FieldLabel>
                    <Textarea
                      id="edit-appointment-remarks"
                      {...field}
                      rows={4}
                      disabled={isSaving}
                      placeholder="Add a short note for the care team…"
                      aria-invalid={fieldState.invalid}
                    />
                    <FieldError errors={[fieldState.error]} />
                  </Field>
                )}
              />
            </FieldGroup>

            {canReschedule ? (
              <p className="text-muted-foreground text-sm">
                To change the{' '}
                {appointment.bookingPath === 'CONSULTATION'
                  ? 'date, time or Doctor'
                  : 'date or time'}
                ,{' '}
                <Link
                  href={`/appointments/${appointment.id}/reschedule`}
                  className="text-primary font-medium underline underline-offset-4"
                >
                  reschedule this Appointment
                </Link>
                .
              </p>
            ) : null}
          </div>

          <SheetFooter className="bg-background flex-row justify-end border-t p-4">
            <Button type="button" variant="outline" onClick={onClose} disabled={isSaving}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSaving} aria-busy={isSaving}>
              <CiFloppyDisk className="size-4" />
              {isSaving ? 'Saving…' : 'Save'}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
