'use client';

import Link from 'next/link';
import { PiCaretDownLight, PiWarningLight } from 'react-icons/pi';

import type { DoctorScheduleAppointment } from '@/app/api/lib/modules/doctor-schedule/schemas/doctor-schedule-schema';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';

import { countOf, formatDay, formatTime } from '../_utils/roster-view';

type RescheduleAlertProps = {
  canReschedule: boolean;
  appointments: DoctorScheduleAppointment[];
  getDoctorName: (doctorId: number) => string;
};

export function RescheduleAlert({
  appointments,
  canReschedule,
  getDoctorName,
}: RescheduleAlertProps) {
  return (
    <Collapsible className="group bg-card border-tone-amber/60 rounded-xl border">
      <div className="flex items-center gap-3 px-5 py-4">
        <span className="bg-tone-amber/20 text-warning flex size-10 shrink-0 items-center justify-center rounded-lg">
          <PiWarningLight className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">
            {countOf(appointments.length, 'Appointment')} to reschedule
          </h2>
          <p className="text-muted-foreground text-sm">
            Booked at a time the Doctor is not on. New bookings are already stopped.
          </p>
        </div>
        <CollapsibleTrigger asChild>
          <Button variant="ghost" size="sm" className="text-primary">
            <span className="group-data-[state=open]:hidden">Show</span>
            <span className="hidden group-data-[state=open]:inline">Hide</span>
            <PiCaretDownLight className="transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none" />
          </Button>
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent>
        <ul className="max-h-96 divide-y overflow-y-auto border-t">
          {appointments.map((appointment) => (
            <li
              key={appointment.id}
              className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
            >
              <div className="min-w-0">
                <p>
                  <span className="font-semibold">{appointment.patientName}</span>{' '}
                  <span className="text-muted-foreground text-xs">{appointment.bookingNumber}</span>
                </p>
                <p className="text-muted-foreground text-sm">
                  {getDoctorName(appointment.doctorId)}, {formatDay(appointment.slotDate)} at{' '}
                  {formatTime(appointment.startTime)}
                </p>
              </div>
              {canReschedule ? (
                <Button asChild variant="outline" size="sm">
                  <Link href={`/appointments/${appointment.id}/reschedule`}>Reschedule</Link>
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}
