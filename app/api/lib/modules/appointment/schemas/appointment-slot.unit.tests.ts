import { describe, expect, it } from 'vitest';

import {
  generatedSlotTimes,
  isCurrentOrFutureProcedureTime,
  isCurrentOrFutureSlotSelection,
  isValidSlotSelection,
} from './appointment-slot';

const context = {
  fromTime: '09:00',
  toTime: '10:00',
  durationMinutes: 15,
};

describe('Appointment slot helpers', () => {
  it('should generate slot start times within the rota window', () => {
    expect(generatedSlotTimes(context)).toEqual(['09:00', '09:15', '09:30', '09:45']);
  });

  it('should accept consecutive selected slots in order', () => {
    expect(isValidSlotSelection(context, ['09:00', '09:15', '09:30'])).toBe(true);
  });

  it('should reject gaps and slots outside the rota window', () => {
    expect(isValidSlotSelection(context, ['09:00', '09:30'])).toBe(false);
    expect(isValidSlotSelection(context, ['10:00'])).toBe(false);
  });

  // 09:07 on 16 July 2026 in Asia/Kolkata.
  const now = new Date('2026-07-16T03:37:00.000Z');

  it('should accept the Doctor slot in progress at the current time', () => {
    expect(isCurrentOrFutureSlotSelection('2026-07-16', '09:00', 15, 'Asia/Kolkata', now)).toBe(
      true
    );
  });

  it('should accept a Doctor slot starting exactly at the current time', () => {
    const atSlotStart = new Date('2026-07-16T03:45:00.000Z');

    expect(
      isCurrentOrFutureSlotSelection('2026-07-16', '09:15', 15, 'Asia/Kolkata', atSlotStart)
    ).toBe(true);
  });

  it('should accept future Doctor slots on the same day and later days', () => {
    expect(isCurrentOrFutureSlotSelection('2026-07-16', '09:15', 15, 'Asia/Kolkata', now)).toBe(
      true
    );
    expect(isCurrentOrFutureSlotSelection('2026-07-17', '08:00', 15, 'Asia/Kolkata', now)).toBe(
      true
    );
  });

  it('should reject a Doctor slot that has already ended', () => {
    expect(isCurrentOrFutureSlotSelection('2026-07-16', '08:45', 15, 'Asia/Kolkata', now)).toBe(
      false
    );
  });

  it('should treat a Doctor slot as past from the minute it ends', () => {
    const atSlotEnd = new Date('2026-07-16T03:45:00.000Z');

    expect(
      isCurrentOrFutureSlotSelection('2026-07-16', '09:00', 15, 'Asia/Kolkata', atSlotEnd)
    ).toBe(false);
  });

  it('should reject Doctor slots on an earlier day', () => {
    expect(isCurrentOrFutureSlotSelection('2026-07-15', '23:45', 15, 'Asia/Kolkata', now)).toBe(
      false
    );
  });

  it('should read the current time in the Tenant time zone', () => {
    // 03:37 UTC is 23:37 on 15 July in America/New_York, so its 23:30 slot is the one in progress.
    expect(isCurrentOrFutureSlotSelection('2026-07-16', '00:00', 15, 'America/New_York', now)).toBe(
      true
    );
    expect(isCurrentOrFutureSlotSelection('2026-07-15', '23:30', 15, 'America/New_York', now)).toBe(
      true
    );
    expect(isCurrentOrFutureSlotSelection('2026-07-15', '23:15', 15, 'America/New_York', now)).toBe(
      false
    );
  });

  it('should accept a Procedure starting in the current 15-minute time slot', () => {
    expect(isCurrentOrFutureProcedureTime('2026-07-16', '09:00', 'Asia/Kolkata', now)).toBe(true);
    expect(isCurrentOrFutureProcedureTime('2026-07-16', '09:15', 'Asia/Kolkata', now)).toBe(true);
  });

  it('should reject a Procedure starting in a 15-minute time slot that has ended', () => {
    expect(isCurrentOrFutureProcedureTime('2026-07-16', '08:45', 'Asia/Kolkata', now)).toBe(false);
    expect(isCurrentOrFutureProcedureTime('2026-07-15', '10:00', 'Asia/Kolkata', now)).toBe(false);
  });
});
