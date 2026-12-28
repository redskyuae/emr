'use client';

import { useState } from 'react';
import { CiFloppyDisk } from 'react-icons/ci';
import { PiSparkleLight } from 'react-icons/pi';

import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';
import { getApiErrorMessage } from '@/app/queries/api-error';
import { useTenantTimeZone } from '@/app/queries/identity-access/useCurrentUser';
import { useAppointmentQuery } from '@/app/queries/appointments/useAppointment';
import { SkeletonCrossfade } from '@/components/app/skeleton-crossfade';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { toDisplayDate } from '../../_utils/appointment-date';
import {
  canSetAppointmentTreatment,
  setTreatmentLabel,
  type TreatmentEditor,
} from '../../_utils/appointment-treatment';
import { DetailField } from '../detail-field';
import { TherapistNotesField, TherapistNotesFieldSkeleton } from '../therapist-notes-field';

function DetailFieldSkeleton() {
  return (
    <div className="space-y-1">
      <Skeleton className="h-4 w-20" />
      <Skeleton className="h-5 w-32" />
    </div>
  );
}

function AppointmentDetailSkeleton({ showTherapistNotes }: { showTherapistNotes: boolean }) {
  return (
    <div className="space-y-4" aria-label="Loading Appointment">
      <div className="flex flex-wrap items-center gap-2">
        <Skeleton className="h-6 w-20 rounded-full" />
        <Skeleton className="h-6 w-24 rounded-full" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {Array.from({ length: 7 }, (_, field) => (
          <DetailFieldSkeleton key={field} />
        ))}
      </div>
      <DetailFieldSkeleton />
      {showTherapistNotes ? <TherapistNotesFieldSkeleton /> : null}
    </div>
  );
}

export function AppointmentDetailSheet({
  appointmentId,
  treatmentEditor,
  showTherapistNotes,
  onSetTreatment,
  onClose,
}: {
  appointmentId: number | null;
  /** Decides, with the Appointment, whether its Treatment can be set. */
  treatmentEditor: TreatmentEditor;
  /** Omitted without the Permissions to assign a Treatment. */
  onSetTreatment?: (appointment: Appointment) => void;
  showTherapistNotes: boolean;
  onClose: () => void;
}) {
  const timeZone = useTenantTimeZone();
  const appointmentQuery = useAppointmentQuery(appointmentId);
  const appointment = appointmentQuery.data;

  // Therapist Notes are UI only for now; start empty for each Appointment opened.
  const [therapistNotes, setTherapistNotes] = useState('');
  const [notesAppointmentId, setNotesAppointmentId] = useState(appointmentId);
  if (notesAppointmentId !== appointmentId) {
    setNotesAppointmentId(appointmentId);
    setTherapistNotes('');
  }

  return (
    <Sheet open={appointmentId !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full gap-0 sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{appointment?.bookingNumber ?? 'Booking'}</SheetTitle>
          <SheetDescription>
            {appointment
              ? `${appointment.patient.firstName} ${appointment.patient.lastName} · MRN ${appointment.patient.mrn}`
              : 'Appointment details'}
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 pb-6">
          {appointmentQuery.isError ? (
            <p className="text-destructive text-sm">{getApiErrorMessage(appointmentQuery.error)}</p>
          ) : null}

          <SkeletonCrossfade
            isLoading={appointmentQuery.isLoading}
            skeleton={<AppointmentDetailSkeleton showTherapistNotes={showTherapistNotes} />}
          >
            {appointment ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="secondary">{appointment.appointmentStatus.name}</Badge>
                  <Badge variant="outline">
                    {appointment.appointmentType?.name ?? appointment.bookingPath}
                  </Badge>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <DetailField label="Doctor" value={appointment.doctor?.name ?? 'N/A'} />
                  <DetailField label="Slot date" value={toDisplayDate(appointment.slotDate)} />
                  <DetailField
                    label="Time"
                    value={
                      appointment.startTime && appointment.endTime
                        ? `${appointment.startTime}–${appointment.endTime}`
                        : appointment.slots.map((slot) => slot.slotTime).join(', ')
                    }
                  />
                  <DetailField label="Rota" value={appointment.rotaName ?? 'N/A'} />
                  <DetailField label="Mode" value={appointment.appointmentMode?.name ?? 'N/A'} />
                  <DetailField
                    label="Reason"
                    value={appointment.appointmentReason?.name ?? 'N/A'}
                  />
                  <DetailField
                    label="Treatment"
                    value={
                      appointment.treatment
                        ? [appointment.treatment.name, appointment.treatmentSession?.label]
                            .filter(Boolean)
                            .join(' · ')
                        : 'N/A'
                    }
                  />
                  {appointment.appointmentCancelledReason ? (
                    <DetailField
                      label="Cancellation reason"
                      value={appointment.appointmentCancelledReason.name}
                    />
                  ) : null}
                  {appointment.rescheduleReason ? (
                    <DetailField label="Rescheduling reason" value={appointment.rescheduleReason} />
                  ) : null}
                  {appointment.cancelledAt ? (
                    <DetailField
                      label="Cancelled at"
                      value={new Date(appointment.cancelledAt).toLocaleString(undefined, {
                        timeZone,
                      })}
                    />
                  ) : null}
                </div>

                <DetailField label="Remarks" value={appointment.remarks} />
                {appointment.notesForTherapist ? (
                  <DetailField label="Notes for Therapist" value={appointment.notesForTherapist} />
                ) : null}

                {onSetTreatment && canSetAppointmentTreatment(appointment, treatmentEditor) ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => onSetTreatment(appointment)}
                  >
                    <PiSparkleLight className="size-4" />
                    {setTreatmentLabel(appointment)}
                  </Button>
                ) : null}

                {showTherapistNotes ? (
                  <TherapistNotesField value={therapistNotes} onChange={setTherapistNotes} />
                ) : null}
              </div>
            ) : null}
          </SkeletonCrossfade>
        </div>

        {showTherapistNotes && appointment ? (
          <SheetFooter className="bg-background flex-row justify-end border-t p-4">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="button" disabled={!therapistNotes.trim()}>
              <CiFloppyDisk className="size-4" />
              Save
            </Button>
          </SheetFooter>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
