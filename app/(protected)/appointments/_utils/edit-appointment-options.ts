import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';
import type { Room } from '@/app/api/lib/modules/room/schemas/room-schema';

export type EditAppointmentOption = {
  id: number;
  name: string;
  disabled?: boolean;
};

/**
 * Keeps the value the Appointment already holds selectable after it has been removed or
 * deactivated, so a correction to another field does not force a change to this one.
 */
export function withCurrentOption(
  options: EditAppointmentOption[],
  current: EditAppointmentOption | null | undefined
): EditAppointmentOption[] {
  if (!current || options.some((option) => option.id === current.id)) return options;

  return [{ id: current.id, name: current.name }, ...options];
}

/** `bookedRoomIds` includes the Appointment's own Room, which it is free to keep. */
export function getEditRoomOptions(
  rooms: Pick<Room, 'id' | 'roomNumber' | 'status'>[],
  bookedRoomIds: readonly number[],
  currentRoomId: Appointment['roomId']
): EditAppointmentOption[] {
  const options = rooms
    .filter((room) => room.status === 'AVAILABLE' || room.id === currentRoomId)
    .map((room) => {
      const isBooked = room.id !== currentRoomId && bookedRoomIds.includes(room.id);

      return {
        id: room.id,
        name: `Room ${room.roomNumber}${isBooked ? ' · Booked for this time' : ''}`,
        disabled: isBooked,
      };
    });

  return withCurrentOption(
    options,
    currentRoomId == null ? null : { id: currentRoomId, name: 'Current Room' }
  );
}
