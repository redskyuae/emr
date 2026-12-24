'use client';

import type { Control } from 'react-hook-form';

import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';
import { useProcedureResourceAvailabilityQuery } from '@/app/queries/appointments/useProcedureResourceAvailability';
import { useDoctorsQuery } from '@/app/queries/doctors/useDoctors';
import { useRoomsQuery } from '@/app/queries/rooms/useRooms';
import { useTherapistsQuery } from '@/app/queries/therapists/useTherapists';
import {
  NO_DOCTOR,
  withCurrentOption,
  type EditAppointmentFormValues,
} from '../_utils/edit-appointment-form';
import { EditAppointmentSelect } from './edit-appointment-select';

/** Rooms and Therapists booked by another Appointment at this time are shown but not offered. */
export function EditProcedureFields({
  control,
  disabled,
  appointment,
  canReassignTherapist,
}: {
  control: Control<EditAppointmentFormValues>;
  disabled: boolean;
  appointment: Appointment;
  canReassignTherapist: boolean;
}) {
  const { roomId, doctor, therapist, slotDate, startTime, endTime } = appointment;
  const doctorsQuery = useDoctorsQuery({ page: 1, limit: 999, status: 'active' });
  const roomsQuery = useRoomsQuery({ page: 1, limit: 999, status: 'AVAILABLE' });
  const therapistsQuery = useTherapistsQuery(
    { page: 1, limit: 999, status: 'active' },
    { enabled: canReassignTherapist }
  );
  const availabilityQuery = useProcedureResourceAvailabilityQuery(
    { slotDate, startTime: startTime ?? '', endTime: endTime ?? '' },
    { enabled: Boolean(startTime && endTime) }
  );
  const bookedRoomIds = availabilityQuery.data?.roomIds ?? [];
  const bookedTherapistIds = availabilityQuery.data?.therapistIds ?? [];

  const doctorOptions = withCurrentOption(
    (doctorsQuery.data?.data ?? []).map(({ id, name }) => ({ value: String(id), label: name })),
    { value: doctor ? String(doctor.id) : '', label: doctor?.name ?? '' }
  );
  const roomOptions = withCurrentOption(
    (roomsQuery.data?.data ?? []).map(({ id, roomNumber }) => {
      const isBooked = bookedRoomIds.includes(id) && id !== roomId;
      return {
        value: String(id),
        disabled: isBooked,
        label: `Room ${roomNumber}${isBooked ? ' · Booked' : ''}`,
      };
    }),
    { value: roomId ? String(roomId) : '', label: 'Current Room' }
  );
  const therapistOptions = withCurrentOption(
    (therapistsQuery.data?.data ?? []).map(({ id, name }) => {
      const isBooked = bookedTherapistIds.includes(id) && id !== therapist?.id;
      return {
        value: String(id),
        disabled: isBooked,
        label: `${name}${isBooked ? ' · Booked' : ''}`,
      };
    }),
    { value: therapist ? String(therapist.id) : '', label: therapist?.name ?? '' }
  );

  return (
    <>
      <EditAppointmentSelect
        name="doctorId"
        label="Doctor"
        control={control}
        disabled={disabled}
        options={[{ value: NO_DOCTOR, label: 'N/A' }, ...doctorOptions]}
      />
      <EditAppointmentSelect
        name="roomId"
        label="Room"
        control={control}
        disabled={disabled}
        options={roomOptions}
      />
      <EditAppointmentSelect
        name="therapistId"
        label="Therapist"
        control={control}
        disabled={disabled || !canReassignTherapist}
        options={therapistOptions}
        description={
          canReassignTherapist ? undefined : 'You do not have permission to change the Therapist.'
        }
      />
    </>
  );
}
