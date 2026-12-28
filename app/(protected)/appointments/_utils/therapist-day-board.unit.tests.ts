import { describe, expect, it } from 'vitest';

import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';
import {
  buildTherapistDayBoard,
  dayRowStarts,
  gridScrollStart,
  nowOnGrid,
} from './therapist-day-board';

const SHANTHI = { id: 1, name: 'Shanthi' };
const ARJUN = { id: 2, name: 'Arjun' };

function appointment(overrides: Partial<Appointment> = {}): Appointment {
  return {
    id: 1,
    tenantId: 'tenant-test',
    cancelledAt: null,
    remarks: null,
    rescheduleReason: null,
    notesForTherapist: null,
    rotaName: null,
    doctorRotaId: null,
    bookingNumber: 'APT-1001',
    bookingPath: 'PROCEDURE',
    slotDate: '2026-12-13',
    startTime: '09:00',
    endTime: '09:30',
    createdOn: new Date('2026-12-12T09:00:00Z'),
    slots: [],
    patient: {
      id: 7,
      firstName: 'Meera',
      lastName: 'Nair',
      mrn: 'MRN-1007',
      phone: '0555941937',
      registrationStatus: 'registered',
    },
    doctor: null,
    therapist: SHANTHI,
    appointmentType: null,
    appointmentMode: null,
    appointmentReason: null,
    appointmentCancelledReason: null,
    appointmentStatus: { id: 2, code: 'CNF', category: 'confirmed', name: 'Confirmed' },
    treatment: null,
    treatmentSession: null,
    ...overrides,
  };
}

describe('dayRowStarts', () => {
  it('should list one row start for every 15 minutes of the day range', () => {
    expect(dayRowStarts(8 * 60, 9 * 60)).toEqual([480, 495, 510, 525]);
  });
});

describe('nowOnGrid', () => {
  it('should place the current time when it falls inside the day shown', () => {
    expect(nowOnGrid(10 * 60 + 42, 8 * 60, 18 * 60)).toBe(10 * 60 + 42);
  });

  it('should leave the current time off the grid before the day starts or from its end', () => {
    expect(nowOnGrid(7 * 60 + 59, 8 * 60, 18 * 60)).toBeNull();
    expect(nowOnGrid(18 * 60, 8 * 60, 18 * 60)).toBeNull();
    expect(nowOnGrid(null, 8 * 60, 18 * 60)).toBeNull();
  });
});

describe('gridScrollStart', () => {
  it('should open half an hour before now, on a row boundary', () => {
    expect(gridScrollStart({ dayStart: 8 * 60, firstStart: 9 * 60 }, 10 * 60 + 42)).toBe(
      10 * 60 + 0
    );
  });

  it('should open half an hour before the first booking when now is not on the grid', () => {
    expect(gridScrollStart({ dayStart: 8 * 60, firstStart: 11 * 60 }, null)).toBe(10 * 60 + 30);
  });

  it('should never open before the day starts, nor move on an empty grid', () => {
    expect(gridScrollStart({ dayStart: 8 * 60, firstStart: 8 * 60 + 15 }, null)).toBe(8 * 60);
    expect(gridScrollStart({ dayStart: 8 * 60, firstStart: null }, null)).toBe(8 * 60);
  });
});

describe('buildTherapistDayBoard', () => {
  it('should give each Therapist a column in name order with No Therapist last', () => {
    const board = buildTherapistDayBoard([
      appointment({ id: 1, therapist: SHANTHI }),
      appointment({ id: 2, therapist: null }),
      appointment({ id: 3, therapist: ARJUN }),
    ]);

    expect(board.columns.map(({ therapist }) => therapist?.name ?? null)).toEqual([
      'Arjun',
      'Shanthi',
      null,
    ]);
  });

  it('should order each column by time and total its booked minutes', () => {
    const board = buildTherapistDayBoard([
      appointment({ id: 1, startTime: '14:00', endTime: '15:00' }),
      appointment({ id: 2, startTime: '09:00', endTime: '09:45' }),
    ]);
    const [column] = board.columns;

    expect(column.appointments.map(({ appointment: { id } }) => id)).toEqual([2, 1]);
    expect(column.bookedMinutes).toBe(105);
    expect(column.firstStart).toBe(540);
    expect(column.lastEnd).toBe(900);
    expect(board.firstStart).toBe(540);
    expect(board.lastEnd).toBe(900);
    expect(board.bookedMinutes).toBe(105);
    expect(board.appointmentCount).toBe(2);
  });

  it('should keep back-to-back Appointments in one lane', () => {
    const board = buildTherapistDayBoard([
      appointment({ id: 1, startTime: '09:00', endTime: '09:30' }),
      appointment({ id: 2, startTime: '09:30', endTime: '10:00' }),
    ]);

    expect(
      board.columns[0].appointments.map(({ lane, laneCount }) => ({ lane, laneCount }))
    ).toEqual([
      { lane: 0, laneCount: 1 },
      { lane: 0, laneCount: 1 },
    ]);
  });

  it('should place overlapping Appointments side by side', () => {
    const board = buildTherapistDayBoard([
      appointment({ id: 1, startTime: '09:00', endTime: '10:00' }),
      appointment({ id: 2, startTime: '09:30', endTime: '10:30' }),
      appointment({ id: 3, startTime: '10:00', endTime: '10:15' }),
      appointment({ id: 4, startTime: '11:00', endTime: '11:30' }),
    ]);

    expect(
      board.columns[0].appointments.map(({ appointment: { id }, lane, laneCount }) => ({
        id,
        lane,
        laneCount,
      }))
    ).toEqual([
      { id: 1, lane: 0, laneCount: 2 },
      { id: 2, lane: 1, laneCount: 2 },
      { id: 3, lane: 0, laneCount: 2 },
      { id: 4, lane: 0, laneCount: 1 },
    ]);
  });

  it('should show 8 AM to 6 PM on a day booked inside those hours', () => {
    const board = buildTherapistDayBoard([appointment()]);

    expect(board.dayStart).toBe(8 * 60);
    expect(board.dayEnd).toBe(18 * 60);
  });

  it('should widen the day to whole rows around early and late Appointments', () => {
    const board = buildTherapistDayBoard([
      appointment({ id: 1, startTime: '07:10', endTime: '07:40' }),
      appointment({ id: 2, startTime: '19:00', endTime: '19:50' }),
    ]);

    expect(board.dayStart).toBe(7 * 60);
    expect(board.dayEnd).toBe(20 * 60);
  });

  it('should leave a booking with no recorded end out of booked time but still place it', () => {
    const board = buildTherapistDayBoard([
      appointment({ id: 1, startTime: '09:00', endTime: '09:30' }),
      appointment({
        id: 2,
        startTime: null,
        endTime: null,
        slots: [{ status: 'Booked', slotTime: '09:15' }],
      }),
      appointment({ id: 3, startTime: '09:30', endTime: '10:00' }),
    ]);
    const [column] = board.columns;

    expect(column.bookedMinutes).toBe(60);
    expect(board.unknownEndCount).toBe(1);
    expect(
      column.appointments.map(({ appointment: { id }, endMinutes, blockEndMinutes, lane }) => ({
        id,
        endMinutes,
        blockEndMinutes,
        lane,
      }))
    ).toEqual([
      { id: 1, endMinutes: 570, blockEndMinutes: 570, lane: 0 },
      { id: 2, endMinutes: null, blockEndMinutes: 570, lane: 1 },
      { id: 3, endMinutes: 600, blockEndMinutes: 600, lane: 0 },
    ]);
  });

  it('should leave the last end unknown when the last booking has no recorded end', () => {
    const board = buildTherapistDayBoard([
      appointment({ id: 1, startTime: '09:00', endTime: '09:30' }),
      appointment({
        id: 2,
        startTime: null,
        endTime: null,
        slots: [{ status: 'Booked', slotTime: '10:00' }],
      }),
    ]);

    expect(board.columns[0].lastEnd).toBeNull();
    expect(board.lastEnd).toBeNull();
    expect(board.firstStart).toBe(540);
  });

  it('should leave the last end unknown when an unknown-end booking starts before the last recorded end', () => {
    const board = buildTherapistDayBoard([
      appointment({ id: 1, startTime: '09:00', endTime: '11:00' }),
      appointment({
        id: 2,
        startTime: null,
        endTime: null,
        slots: [{ status: 'Booked', slotTime: '10:00' }],
      }),
    ]);

    expect(board.columns[0].lastEnd).toBeNull();
    expect(board.lastEnd).toBeNull();
  });

  it('should keep Appointments with no time off the grid', () => {
    const untimed = appointment({ id: 9, startTime: null, endTime: null });
    const board = buildTherapistDayBoard([untimed]);

    expect(board.columns).toEqual([]);
    expect(board.firstStart).toBeNull();
    expect(board.lastEnd).toBeNull();
    expect(board.unplaced).toEqual([untimed]);
    expect(board.appointmentCount).toBe(1);
  });
});
