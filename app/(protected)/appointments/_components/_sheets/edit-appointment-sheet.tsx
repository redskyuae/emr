'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { CiWarning } from 'react-icons/ci';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';

import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';
import { getApiErrorMessage } from '@/app/queries/api-error';
import { useUpdateAppointment } from '@/app/queries/appointments/useUpdateAppointment';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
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
} from '../../_utils/edit-appointment-form';
import { EditConsultationFields } from '../edit-consultation-fields';
import { EditProcedureFields } from '../edit-procedure-fields';

export function EditAppointmentSheet({
  appointment,
  canReassignTherapist,
  onClose,
}: {
  appointment: Appointment;
  /** The user holds `appointment:reassign-therapist`; without it the Therapist is read-only. */
  canReassignTherapist: boolean;
  onClose: () => void;
}) {
  const updateAppointment = useUpdateAppointment();
  const isSaving = updateAppointment.isPending;
  const form = useForm<EditAppointmentFormValues>({
    mode: 'onTouched',
    defaultValues: toEditAppointmentFormValues(appointment),
    resolver: zodResolver(editAppointmentFormSchema),
  });
  const { errors, isDirty } = form.formState;

  async function save(values: EditAppointmentFormValues) {
    const request = toUpdateAppointmentRequest(appointment, values);

    if (Object.keys(request).length === 0) {
      onClose();
      return;
    }

    try {
      await updateAppointment.mutateAsync({ appointmentId: appointment.id, request });
      toast.success(`${appointment.bookingNumber} updated.`);
      onClose();
    } catch (error) {
      form.setError('root', { type: 'server', message: getApiErrorMessage(error) });
    }
  }

  return (
    <Sheet open onOpenChange={(open) => !open && !isSaving && onClose()}>
      <SheetContent className="w-full gap-0 sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Edit {appointment.bookingNumber}</SheetTitle>
          <SheetDescription>
            {appointment.patient.firstName} {appointment.patient.lastName} · MRN{' '}
            {appointment.patient.mrn}
          </SheetDescription>
        </SheetHeader>

        <form className="flex min-h-0 flex-1 flex-col" onSubmit={form.handleSubmit(save)}>
          <div className="flex-1 space-y-4 overflow-y-auto px-4 pb-6">
            <p className="text-muted-foreground text-sm">
              Use Reschedule to change the date or time, and Change Treatment to change the
              Treatment.
            </p>

            {appointment.bookingPath === 'PROCEDURE' ? (
              <EditProcedureFields
                control={form.control}
                disabled={isSaving}
                appointment={appointment}
                canReassignTherapist={canReassignTherapist}
              />
            ) : (
              <EditConsultationFields
                control={form.control}
                disabled={isSaving}
                appointment={appointment}
              />
            )}

            <Field data-invalid={Boolean(errors.remarks)}>
              <FieldLabel htmlFor="edit-appointment-remarks">Remarks</FieldLabel>
              <Textarea
                id="edit-appointment-remarks"
                rows={3}
                disabled={isSaving}
                aria-invalid={Boolean(errors.remarks)}
                {...form.register('remarks')}
              />
              <FieldError errors={[errors.remarks]} />
            </Field>

            {errors.root?.message ? (
              <Alert variant="destructive">
                <CiWarning className="size-4" />
                <AlertTitle>Could not save the Appointment</AlertTitle>
                <AlertDescription>{errors.root.message}</AlertDescription>
              </Alert>
            ) : null}
          </div>

          <SheetFooter className="bg-background flex-row justify-end border-t p-4">
            <Button type="button" variant="outline" disabled={isSaving} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!isDirty || isSaving} aria-busy={isSaving}>
              {isSaving ? 'Saving…' : 'Save Changes'}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
