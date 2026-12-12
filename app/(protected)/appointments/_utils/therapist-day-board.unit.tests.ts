import { describe, expect, it } from 'vitest';

import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';
import {
  appointmentServiceLabel,
  appointmentTimeRange,
  buildTherapistDayBoard,
  formatBookingTime,
  formatClockTime,
  formatDuration,
  patientFullName,
  dayRowStarts,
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

describe('Therapist Day View time formatting', () => {
  it('should write times the way the schedule sheet does', () => {
    expect(formatClockTime(0)).toBe('12:00 AM');
    expect(formatClockTime(8 * 60)).toBe('8:00 AM');
    expect(formatClockTime(12 * 60 + 15)).toBe('12:15 PM');
    expect(formatClockTime(17 * 60 + 45)).toBe('5:45 PM');
  });

  it('should join a start and an end into one range', () => {
    expect(formatBookingTime(9 * 60, 9 * 60 + 30)).toBe('9:00 AM – 9:30 AM');
  });

  it('should write a duration in hours and minutes', () => {
    expect(formatDuration(45)).toBe('45 min');
    expect(formatDuration(120)).toBe('2 h');
    expect(formatDuration(90)).toBe('1 h 30 min');
  });

  it('should list one row start for every 15 minutes of the day range', () => {
    expect(dayRowStarts(8 * 60, 9 * 60)).toEqual([480, 495, 510, 525]);
  });
});

describe('Therapist Day View Appointment details', () => {
  it('should take the time range from the start and end time', () => {
    expect(appointmentTimeRange(appointment())).toEqual({ startMinutes: 540, endMinutes: 570 });
  });

  it('should fall back to the reserved slots when there is no start and end time', () => {
    const fromSlots = appointment({
      startTime: null,
      endTime: null,
      slots: [
        { status: 'Booked', slotTime: '10:30' },
        { status: 'Booked', slotTime: '10:00' },
      ],
    });

    expect(appointmentTimeRange(fromSlots)).toEqual({ startMinutes: 600, endMinutes: 660 });
  });

  it('should leave the end of a single slot unknown rather than guess its length', () => {
    const singleSlot = appointment({
      startTime: null,
      endTime: null,
      slots: [{ status: 'Booked', slotTime: '11:00' }],
    });

    expect(appointmentTimeRange(singleSlot)).toEqual({ startMinutes: 660, endMinutes: null });
  });

  it('should say when a booking has no recorded end', () => {
    expect(formatBookingTime(660, null)).toBe('11:00 AM – end not recorded');
    expect(formatBookingTime(660, 690)).toBe('11:00 AM – 11:30 AM');
  });

  it('should return no range when the Appointment has no time at all', () => {
    expect(appointmentTimeRange(appointment({ startTime: null, endTime: null }))).toBeNull();
  });

  it('should name the Procedure first, then the Treatment, then the Appointment type', () => {
    const treatment = { id: 3, name: 'Abhyanga', code: 'ABH' };
    const type = { id: 4, name: 'Follow-up', code: 'FU' };

    expect(
      appointmentServiceLabel(
        appointment({
          treatment,
          treatmentSession: {
            id: 5,
            label: 'Session 1',
            procedure: 'Shirodhara',
            sessionNumber: 1,
            durationMinutes: 45,
            setupMinutes: null,
            cleaningMinutes: null,
            roomType: null,
            therapistSkill: null,
          },
        })
      )
    ).toBe('Shirodhara');
    expect(appointmentServiceLabel(appointment({ treatment, appointmentType: type }))).toBe(
      'Abhyanga'
    );
    expect(appointmentServiceLabel(appointment({ appointmentType: type }))).toBe('Follow-up');
    expect(appointmentServiceLabel(appointment({ bookingPath: 'CONSULTATION' }))).toBe(
      'Consultation'
    );
  });

  it('should join the Patient first and last name', () => {
    expect(patientFullName(appointment())).toBe('Meera Nair');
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
