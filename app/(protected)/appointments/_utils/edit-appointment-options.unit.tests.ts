import { describe, expect, it } from 'vitest';

import { getEditRoomOptions, withCurrentOption } from './edit-appointment-options';

const rooms = [
  { id: 1, roomNumber: '101', status: 'AVAILABLE' },
  { id: 2, roomNumber: '102', status: 'AVAILABLE' },
  { id: 3, roomNumber: '103', status: 'MAINTENANCE' },
] as Parameters<typeof getEditRoomOptions>[0];

describe('Edit Appointment options', () => {
  it('should add the current value only when the list no longer has it', () => {
    const options = [{ id: 1, name: 'In person' }];

    expect(withCurrentOption(options, { id: 1, name: 'In person' })).toBe(options);
    expect(withCurrentOption(options, null)).toBe(options);
    expect(withCurrentOption(options, { id: 2, name: 'Video' })).toEqual([
      { id: 2, name: 'Video' },
      { id: 1, name: 'In person' },
    ]);
  });

  it('should disable Rooms booked by others but keep the current Room selectable', () => {
    expect(getEditRoomOptions(rooms, [1, 2], 1)).toEqual([
      { id: 1, name: 'Room 101', disabled: false },
      { id: 2, name: 'Room 102 · Booked for this time', disabled: true },
    ]);
  });

  it('should keep a current Room that is under maintenance or removed', () => {
    expect(getEditRoomOptions(rooms, [], 3).map(({ id }) => id)).toEqual([1, 2, 3]);
    expect(getEditRoomOptions(rooms, [], 99)[0]).toEqual({ id: 99, name: 'Current Room' });
  });
});
