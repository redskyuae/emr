'use client';

import Link from 'next/link';
import { CiCalendarDate, CiCircleRemove, CiEdit, CiPhone, CiTrash, CiUser } from 'react-icons/ci';
import { PiDotsThreeLight, PiEyeLight, PiPlusLight, PiSparkleLight } from 'react-icons/pi';

import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import {
  tableCellClass,
  tableHeadCellClass,
  tableHeadRowClass,
} from '@/components/ui/table-styles';
import { cn } from '@/lib/utils';
import { canDeleteAppointment, canEditAppointment } from '../_utils/appointment-actions';
import { canCancelAppointment } from '../_utils/appointment-cancellation';
import { appointmentStatusVariant } from '../_utils/appointment-status';
import {
  canSetAppointmentTreatment,
  setTreatmentLabel,
  type TreatmentEditor,
} from '../_utils/appointment-treatment';
import { appointmentTypeLabel } from '../_utils/appointment-type-label';

// Actions stays in view while the other columns scroll under it, so its cells are opaque: the
// header band and row hover tints are mixed into the card colour.
const stickyActionsClass = 'sticky right-0 z-10 text-right';
const actionsHeadCellClass = cn(
  tableHeadCellClass,
  stickyActionsClass,
  'bg-[color-mix(in_oklab,var(--muted)_60%,var(--card))]'
);
const actionsCellClass = cn(
  tableCellClass,
  stickyActionsClass,
  'bg-card group-hover/row:bg-[color-mix(in_oklab,var(--muted)_50%,var(--card))]'
);

function formatSlotRange(appointment: Appointment) {
  if (appointment.startTime && appointment.endTime) {
    return `${appointment.startTime}-${appointment.endTime}`;
  }

  if (appointment.slots.length === 0) {
    return 'No slots';
  }

  const first = appointment.slots[0]?.slotTime;
  const last = appointment.slots.at(-1)?.slotTime;

  if (!first || !last) {
    return 'No slots';
  }

  return first === last ? first : `${first}-${last}`;
}

export function AppointmentsTable({
  appointments,
  total,
  totalPages,
  page,
  pageSize,
  isFetching,
  onPageChange,
  onOpen,
  onEdit,
  onDelete,
  onCancel,
  onSetTreatment,
  treatmentEditor,
  canReschedule,
  showCreateVisit = true,
  label = 'Appointments',
}: {
  appointments: Appointment[];
  total: number;
  totalPages: number;
  page: number;
  pageSize: number;
  isFetching: boolean;
  onPageChange: (page: number) => void;
  /** Shows the Appointment's details. */
  onOpen: (appointment: Appointment) => void;
  /** Omitted without `appointment:update`, which hides Edit Appointment. */
  onEdit?: (appointment: Appointment) => void;
  /** Omitted without `appointment:delete`, which hides Delete Appointment. */
  onDelete?: (appointment: Appointment) => void;
  /** Omitted without the Permissions to assign a Treatment, which hides Add / Change Treatment. */
  onSetTreatment?: (appointment: Appointment) => void;
  /** Decides, with the Appointment, whether its Treatment can be set. */
  treatmentEditor: TreatmentEditor;
  /** Omitted without `appointment:cancel`, which hides Cancel Appointment. */
  onCancel?: (appointment: Appointment) => void;
  /** The user holds `appointment:reschedule`; without it Reschedule is hidden. */
  canReschedule: boolean;
  /** False for a Doctor, which hides Create Visit. */
  showCreateVisit?: boolean;
  label?: string;
}) {
  return (
    <div className="bg-card overflow-hidden rounded-xl border" aria-busy={isFetching}>
      <div
        className={cn(
          'scroll-pr-28 overflow-x-auto',
          isFetching && 'opacity-70 transition-opacity'
        )}
      >
        <table aria-label={label} className="w-full min-w-[1080px] text-sm">
          <thead>
            <tr className={cn(tableHeadRowClass, 'whitespace-nowrap')}>
              <th className={tableHeadCellClass}>Booking</th>
              <th className={tableHeadCellClass}>Date / Slot</th>
              <th className={tableHeadCellClass}>Patient</th>
              <th className={tableHeadCellClass}>Doctor</th>
              <th className={tableHeadCellClass}>Therapist</th>
              <th className={tableHeadCellClass}>Treatment</th>
              <th className={tableHeadCellClass}>Type</th>
              <th className={tableHeadCellClass}>Status</th>
              <th className={actionsHeadCellClass}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {appointments.map((appointment) => {
              const reschedulable =
                appointment.appointmentStatus.category === 'scheduled' ||
                appointment.appointmentStatus.category === 'confirmed';
              const cancellable = canCancelAppointment(appointment.appointmentStatus.category);

              return (
                <tr
                  key={appointment.id}
                  className="group/row hover:bg-muted/50 border-b last:border-b-0"
                >
                  <td className={tableCellClass}>
                    <p className="font-mono text-sm font-medium whitespace-nowrap">
                      {appointment.bookingNumber}
                    </p>
                    <p className="text-muted-foreground text-xs">
                      {appointment.bookingPath === 'PROCEDURE'
                        ? 'Procedure'
                        : (appointment.rotaName ?? 'Consultation')}
                    </p>
                  </td>
                  <td className={cn(tableCellClass, 'whitespace-nowrap')}>
                    <p className="font-medium tabular-nums">{appointment.slotDate}</p>
                    <p className="text-muted-foreground text-xs tabular-nums">
                      {formatSlotRange(appointment)}
                    </p>
                  </td>
                  <td className={tableCellClass}>
                    <Link
                      href={`/patients/${appointment.patient.id}`}
                      className="font-medium hover:underline"
                    >
                      {appointment.patient.firstName} {appointment.patient.lastName}
                    </Link>
                    <p className="text-muted-foreground text-xs whitespace-nowrap">
                      MRN {appointment.patient.mrn}
                    </p>
                    <a
                      href={`tel:${appointment.patient.phone}`}
                      className="text-primary inline-flex items-center gap-1 text-xs whitespace-nowrap hover:underline"
                      aria-label={`Call ${appointment.patient.firstName} ${appointment.patient.lastName} at ${appointment.patient.phone}`}
                    >
                      <CiPhone className="size-3" aria-hidden="true" />
                      {appointment.patient.phone}
                    </a>
                  </td>
                  <td className={cn(tableCellClass, 'min-w-32')}>
                    {appointment.doctor?.name ?? 'N/A'}
                  </td>
                  <td className={cn(tableCellClass, 'min-w-28')}>
                    {appointment.therapist?.name ?? 'N/A'}
                  </td>
                  <td className={cn(tableCellClass, 'min-w-36')}>
                    {/* Wraps early, so a long name does not take the room of the other columns. */}
                    <p className="max-w-64">{appointment.treatment?.name ?? 'N/A'}</p>
                  </td>
                  <td className={tableCellClass}>
                    <Badge variant="secondary">{appointmentTypeLabel(appointment)}</Badge>
                  </td>
                  <td className={tableCellClass}>
                    <Badge
                      variant={appointmentStatusVariant(appointment.appointmentStatus.category)}
                    >
                      {appointment.appointmentStatus.name}
                    </Badge>
                  </td>
                  <td className={actionsCellClass}>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Actions for ${appointment.bookingNumber}`}
                        >
                          <PiDotsThreeLight className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-56">
                        <DropdownMenuItem onSelect={() => onOpen(appointment)}>
                          <PiEyeLight className="size-4" />
                          View Details
                        </DropdownMenuItem>
                        {onEdit ? (
                          <DropdownMenuItem
                            disabled={!canEditAppointment(appointment.appointmentStatus.category)}
                            onSelect={() => onEdit(appointment)}
                          >
                            <CiEdit className="size-4" />
                            Edit Appointment
                          </DropdownMenuItem>
                        ) : null}
                        {onSetTreatment &&
                        canSetAppointmentTreatment(appointment, treatmentEditor) ? (
                          <DropdownMenuItem onSelect={() => onSetTreatment(appointment)}>
                            <PiSparkleLight className="size-4" />
                            {setTreatmentLabel(appointment)}
                          </DropdownMenuItem>
                        ) : null}
                        {!canReschedule ? null : reschedulable ? (
                          <DropdownMenuItem asChild>
                            <Link href={`/appointments/${appointment.id}/reschedule`}>
                              <CiCalendarDate className="size-4" />
                              Reschedule
                            </Link>
                          </DropdownMenuItem>
                        ) : (
                          <DropdownMenuItem disabled>
                            <CiCalendarDate className="size-4" />
                            Reschedule
                          </DropdownMenuItem>
                        )}
                        {onCancel ? (
                          <DropdownMenuItem
                            disabled={!cancellable}
                            className="text-destructive focus:text-destructive"
                            onSelect={() => onCancel(appointment)}
                          >
                            <CiCircleRemove className="size-4" />
                            Cancel Appointment
                          </DropdownMenuItem>
                        ) : null}
                        <DropdownMenuItem asChild>
                          <Link href={`/patients/${appointment.patient.id}`}>
                            <CiUser className="size-4" />
                            Open Patient
                          </Link>
                        </DropdownMenuItem>
                        {showCreateVisit ? (
                          <DropdownMenuItem asChild>
                            <Link href={`/visits/new?appointmentId=${appointment.id}`}>
                              <PiPlusLight className="size-4" />
                              Create Visit
                            </Link>
                          </DropdownMenuItem>
                        ) : null}
                        {onDelete ? (
                          <DropdownMenuItem
                            disabled={!canDeleteAppointment(appointment.appointmentStatus.category)}
                            className="text-destructive focus:text-destructive"
                            onSelect={() => onDelete(appointment)}
                          >
                            <CiTrash className="size-4" />
                            Delete Appointment
                          </DropdownMenuItem>
                        ) : null}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-col items-center justify-between gap-3 border-t p-3 sm:flex-row">
        <p className="text-muted-foreground text-sm" aria-live="polite">
          Showing {(page - 1) * pageSize + 1}&ndash;{Math.min(page * pageSize, total)} of {total}
          {totalPages > 1 ? ` · Page ${page} of ${totalPages}` : ''}
        </p>
        {totalPages > 1 ? (
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page <= 1 || isFetching}
              onClick={() => onPageChange(page - 1)}
            >
              Previous
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page >= totalPages || isFetching}
              onClick={() => onPageChange(page + 1)}
            >
              Next
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

// Mirrors the loaded table: the same header, one sized skeleton per cell for a full page
// (five rows), and the "Showing … of …" footer with its pager.
export function AppointmentsTableSkeleton() {
  return (
    <div className="bg-card overflow-hidden rounded-xl border">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1080px] text-sm">
          <thead>
            <tr className={cn(tableHeadRowClass, 'whitespace-nowrap')}>
              <th className={tableHeadCellClass}>Booking</th>
              <th className={tableHeadCellClass}>Date / Slot</th>
              <th className={tableHeadCellClass}>Patient</th>
              <th className={tableHeadCellClass}>Doctor</th>
              <th className={tableHeadCellClass}>Therapist</th>
              <th className={tableHeadCellClass}>Treatment</th>
              <th className={tableHeadCellClass}>Type</th>
              <th className={tableHeadCellClass}>Status</th>
              <th className={actionsHeadCellClass}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: 5 }, (_, row) => (
              <tr key={row} className="border-b last:border-b-0">
                <td className={tableCellClass}>
                  <div className="space-y-1.5">
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-3 w-20" />
                  </div>
                </td>
                <td className={tableCellClass}>
                  <div className="space-y-1.5">
                    <Skeleton className="h-4 w-20" />
                    <Skeleton className="h-3 w-24" />
                  </div>
                </td>
                <td className={tableCellClass}>
                  <div className="space-y-1.5">
                    <Skeleton className="h-4 w-32" />
                    <Skeleton className="h-3 w-20" />
                    <div className="flex items-center gap-1">
                      <Skeleton className="size-3 rounded-full" />
                      <Skeleton className="h-3 w-24" />
                    </div>
                  </div>
                </td>
                <td className={tableCellClass}>
                  <Skeleton className="h-4 w-28" />
                </td>
                <td className={tableCellClass}>
                  <Skeleton className="h-4 w-24" />
                </td>
                <td className={tableCellClass}>
                  <Skeleton className="h-4 w-28" />
                </td>
                <td className={tableCellClass}>
                  <Skeleton className="h-6 w-24 rounded-full" />
                </td>
                <td className={tableCellClass}>
                  <Skeleton className="h-6 w-20 rounded-full" />
                </td>
                <td className={actionsCellClass}>
                  <Skeleton className="ml-auto size-9" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-col items-center justify-between gap-3 border-t p-3 sm:flex-row">
        <Skeleton className="h-4 w-40" />
        <div className="flex gap-2">
          <Skeleton className="h-8 w-20" />
          <Skeleton className="h-8 w-16" />
        </div>
      </div>
    </div>
  );
}
