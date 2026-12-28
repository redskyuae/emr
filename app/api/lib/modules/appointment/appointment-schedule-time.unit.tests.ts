import { describe, expect, it } from 'vitest';

import {
  appointmentServiceLabel,
  appointmentTimeRange,
  formatBookingTime,
  formatClockTime,
  formatDuration,
  patientFullName,
} from './appointment-schedule-time';
import type { Appointment } from './schemas/appointment-schema';

const SHANTHI = { id: 1, name: 'Shanthi' };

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
