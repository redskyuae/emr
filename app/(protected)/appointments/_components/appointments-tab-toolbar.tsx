'use client';

import { CiSearch } from 'react-icons/ci';
import { PiArrowCounterClockwiseLight } from 'react-icons/pi';

import type { DownloadAppointmentsExportRequest } from '@/app/api/v1/appointments/export/types';
import { Card, CardContent } from '@/components/ui/card';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
} from '@/components/ui/input-group';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { AppointmentExportActions } from './appointment-export-actions';

const ALL_FILTER = 'all';

type FilterOption = {
  id: number;
  name: string;
};

export function AppointmentsTabToolbar({
  appointmentStatusId,
  appointmentStatuses,
  disabled,
  doctorId,
  doctors,
  exportFilters,
  fromDateValue,
  hasAppointments,
  hasCustomFromDate,
  onAppointmentStatusChange,
  onDoctorChange,
  onFromDateChange,
  onSearchChange,
  onTherapistChange,
  searchTerm,
  therapistId,
  therapists,
}: {
  appointmentStatusId: string | null;
  appointmentStatuses: FilterOption[];
  disabled: boolean;
  doctorId: string | null;
  doctors: FilterOption[];
  exportFilters: Omit<DownloadAppointmentsExportRequest, 'format'>;
  fromDateValue?: string;
  hasAppointments: boolean;
  /** A From Date other than the default is chosen, so its reset button shows. */
  hasCustomFromDate?: boolean;
  onAppointmentStatusChange: (value: string | null) => void;
  /** Omitted for a Doctor, whose list holds only their own Appointments. */
  onDoctorChange?: (value: string | null) => void;
  onFromDateChange?: (value: string | null) => void;
  onSearchChange: (value: string) => void;
  onTherapistChange: (value: string | null) => void;
  searchTerm: string;
  therapistId: string | null;
  therapists: FilterOption[];
}) {
  return (
    <Card>
      <CardContent className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center">
        {onFromDateChange ? (
          <InputGroup className="lg:w-56">
            <InputGroupAddon>
              <InputGroupText>From</InputGroupText>
            </InputGroupAddon>
            <InputGroupInput
              type="date"
              value={fromDateValue ?? ''}
              onChange={(event) => onFromDateChange(event.target.value || null)}
              aria-label="Filter appointments from date"
            />
            {/* Shown only when needed: a disabled control inside InputGroup greys out the whole field. */}
            {hasCustomFromDate ? (
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  size="icon-xs"
                  onClick={() => onFromDateChange(null)}
                  aria-label="Reset From Date to tomorrow"
                  title="Reset From Date"
                >
                  <PiArrowCounterClockwiseLight className="size-4" aria-hidden="true" />
                </InputGroupButton>
              </InputGroupAddon>
            ) : null}
          </InputGroup>
        ) : null}

        {onDoctorChange ? (
          <Select
            value={doctorId ?? ALL_FILTER}
            onValueChange={(value) => onDoctorChange(value === ALL_FILTER ? null : value)}
          >
            <SelectTrigger className="lg:w-52" aria-label="Filter by doctor">
              <SelectValue placeholder="All doctors" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_FILTER}>All doctors</SelectItem>
              {doctors.map((doctor) => (
                <SelectItem key={doctor.id} value={String(doctor.id)}>
                  {doctor.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}

        <Select
          value={therapistId ?? ALL_FILTER}
          onValueChange={(value) => onTherapistChange(value === ALL_FILTER ? null : value)}
        >
          <SelectTrigger className="lg:w-52" aria-label="Filter by Therapist">
            <SelectValue placeholder="All Therapists" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_FILTER}>All Therapists</SelectItem>
            {therapists.map((therapist) => (
              <SelectItem key={therapist.id} value={String(therapist.id)}>
                {therapist.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={appointmentStatusId ?? ALL_FILTER}
          onValueChange={(value) => onAppointmentStatusChange(value === ALL_FILTER ? null : value)}
        >
          <SelectTrigger className="lg:w-48" aria-label="Filter by status">
            <SelectValue placeholder="All statuses" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_FILTER}>All statuses</SelectItem>
            {appointmentStatuses.map((status) => (
              <SelectItem key={status.id} value={String(status.id)}>
                {status.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <InputGroup className="lg:max-w-xs">
          <InputGroupAddon>
            <CiSearch className="size-4" />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            value={searchTerm}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Search booking, MRN, patient or doctor..."
            aria-label="Search appointments"
          />
        </InputGroup>

        {/* Empty, and so hidden, without `appointment:export`. */}
        <div className="flex flex-wrap gap-2 empty:hidden lg:ml-auto">
          <AppointmentExportActions
            filters={exportFilters}
            hasAppointments={hasAppointments}
            disabled={disabled}
          />
        </div>
      </CardContent>
    </Card>
  );
}
