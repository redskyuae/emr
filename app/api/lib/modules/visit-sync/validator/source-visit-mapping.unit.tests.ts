import { describe, expect, it } from 'vitest';

import type { SourceVisit } from '../schemas/visit-sync-schema';
import {
  admitSourceKeys,
  localDateOf,
  resolveSyncedStatus,
  resolveTransitionTimes,
  tenantLocalToInstant,
  tenantToday,
} from './source-visit-mapping';

function sourceVisit(overrides: Partial<SourceVisit> = {}): SourceVisit {
  return {
    patientSourceId: 4512,
    mrn: 'DH-1042',
    visitNumber: 'V-88',
    visitDate: '2026-12-08T09:30:00',
    visitEndDate: null,
    visitType: 'OPD',
    clinicianLicense: 'GA3674',
    purposeOfVisit: null,
    admitSource: null,
    isCancelled: false,
    cancellationReason: null,
    isDoctorAssessmentDone: false,
    doctorAssessmentCompletedAt: null,
    isEnded: false,
    isDischarged: false,
    dischargeDate: null,
    ...overrides,
  };
}

const CHECKED_IN_AT = new Date('2026-12-08T05:30:00.000Z');
const NOW = new Date('2026-12-08T12:00:00.000Z');
const noTimes = { consultationStartedAt: null, completedAt: null, cancelledAt: null };

describe('admitSourceKeys', () => {
  it('should look an HL7 admit source up by its own name, then by its default code', () => {
    expect(admitSourceKeys('Patient/Self/Walk-in')).toEqual(['patient/self/walk-in', 'self']);
    expect(admitSourceKeys(' Physician referral ')).toEqual(['physician referral', 'docref']);
    expect(admitSourceKeys('Clinic referral')).toEqual(['clinic referral', 'clinref']);
    expect(admitSourceKeys('Transfer from a hospital')).toEqual([
      'transfer from a hospital',
      'hosptrf',
    ]);
    expect(admitSourceKeys('Emergency room')).toEqual(['emergency room', 'emer']);
    expect(admitSourceKeys('Court/law enforcement')).toEqual(['court/law enforcement', 'other']);
  });

  it('should look a value with no alias up by itself only', () => {
    expect(admitSourceKeys('Walk-in')).toEqual(['walk-in']);
    expect(admitSourceKeys('constructor')).toEqual(['constructor']);
  });

  it('should give no keys for an empty value or one that says none is known', () => {
    expect(admitSourceKeys(null)).toEqual([]);
    expect(admitSourceKeys('  ')).toEqual([]);
    expect(admitSourceKeys('Information not available')).toEqual([]);
  });
});

describe('tenantLocalToInstant', () => {
  it('should read a wall-clock time in the Tenant Time Zone', () => {
    expect(tenantLocalToInstant('2026-12-08T09:30:00', 'Asia/Dubai').toISOString()).toBe(
      '2026-12-08T05:30:00.000Z'
    );
    expect(tenantLocalToInstant('2026-12-08T09:30:00', 'Asia/Kolkata').toISOString()).toBe(
      '2026-12-08T04:00:00.000Z'
    );
  });

  it('should keep fractional seconds', () => {
    expect(tenantLocalToInstant('2026-12-08T09:30:00.25', 'UTC').toISOString()).toBe(
      '2026-12-08T09:30:00.250Z'
    );
  });

  it('should drop fractional seconds past the millisecond instead of rounding into the next day', () => {
    expect(tenantLocalToInstant('2026-12-08T23:59:59.9999999', 'UTC').toISOString()).toBe(
      '2026-12-08T23:59:59.999Z'
    );
  });

  it('should keep a year below 100 as written', () => {
    expect(tenantLocalToInstant('0001-01-01T00:00:00', 'UTC').toISOString()).toBe(
      '0001-01-01T00:00:00.000Z'
    );
  });

  it('should read the era of an early year in a time zone behind UTC', () => {
    // New York kept local mean time (UTC-4:56:02) then; the first guess falls in 1 BC.
    expect(tenantLocalToInstant('0001-01-01T00:00:00', 'America/New_York').toISOString()).toBe(
      '0001-01-01T04:56:02.000Z'
    );
  });

  it('should use the offset in force on each side of a daylight-saving change', () => {
    expect(tenantLocalToInstant('2026-03-28T12:00:00', 'Europe/London').toISOString()).toBe(
      '2026-03-28T12:00:00.000Z'
    );
    expect(tenantLocalToInstant('2026-03-30T12:00:00', 'Europe/London').toISOString()).toBe(
      '2026-03-30T11:00:00.000Z'
    );
  });
});

describe('tenantToday', () => {
  it('should give the calendar date in the Tenant Time Zone', () => {
    const lateEvening = new Date('2026-12-08T21:30:00.000Z');

    expect(tenantToday(lateEvening, 'Asia/Dubai')).toBe('2026-12-09');
    expect(tenantToday(lateEvening, 'UTC')).toBe('2026-12-08');
  });
});

describe('localDateOf', () => {
  it('should return the calendar date of a local time', () => {
    expect(localDateOf('2026-12-08T23:59:59')).toBe('2026-12-08');
  });
});

describe('resolveSyncedStatus', () => {
  it('should cancel a cancelled Source Visit whatever its other flags', () => {
    expect(resolveSyncedStatus(sourceVisit({ isCancelled: true, isEnded: true }), null, true)).toBe(
      'CANCELLED'
    );
  });

  it.each([{ isEnded: true }, { isDischarged: true }, { isDoctorAssessmentDone: true }])(
    'should complete a Source Visit with %o',
    (flags) => {
      expect(resolveSyncedStatus(sourceVisit(flags), 'CHECKED_IN', false)).toBe('COMPLETED');
    }
  );

  it.each([null, 'CHECKED_IN', 'IN_CONSULTATION', 'CANCELLED'] as const)(
    'should complete an open Source Visit from an earlier day over %s',
    (existing) => {
      expect(resolveSyncedStatus(sourceVisit(), existing, true)).toBe('COMPLETED');
    }
  );

  it('should check in a new open Source Visit', () => {
    expect(resolveSyncedStatus(sourceVisit(), null, false)).toBe('CHECKED_IN');
  });

  it('should reopen a cancelled Visit when the Source Visit is open again', () => {
    expect(resolveSyncedStatus(sourceVisit(), 'CANCELLED', false)).toBe('CHECKED_IN');
  });

  it.each(['CHECKED_IN', 'IN_CONSULTATION', 'COMPLETED'] as const)(
    'should keep the %s status the EMR reached while the Source Visit is open',
    (existing) => {
      expect(resolveSyncedStatus(sourceVisit(), existing, false)).toBe(existing);
    }
  );
});

describe('resolveTransitionTimes', () => {
  it('should clear every transition time on a Checked In Visit', () => {
    const existing = { ...noTimes, cancelledAt: NOW };

    expect(
      resolveTransitionTimes('CHECKED_IN', sourceVisit(), existing, CHECKED_IN_AT, 'UTC', NOW)
    ).toEqual(noTimes);
  });

  it('should complete at the Doctor assessment time before the end or discharge time', () => {
    const source = sourceVisit({
      doctorAssessmentCompletedAt: '2026-12-08T10:00:00',
      visitEndDate: '2026-12-08T11:00:00',
    });

    expect(
      resolveTransitionTimes('COMPLETED', source, null, CHECKED_IN_AT, 'Asia/Dubai', NOW)
    ).toEqual({
      consultationStartedAt: CHECKED_IN_AT,
      completedAt: new Date('2026-12-08T06:00:00.000Z'),
      cancelledAt: null,
    });
  });

  it('should complete at the Check-in time when the Source Visit gives no end time', () => {
    expect(
      resolveTransitionTimes('COMPLETED', sourceVisit(), null, CHECKED_IN_AT, 'UTC', NOW)
    ).toMatchObject({ completedAt: CHECKED_IN_AT });
  });

  it('should keep the completion time the EMR already recorded', () => {
    const recorded = new Date('2026-12-08T07:15:00.000Z');
    const existing = { ...noTimes, consultationStartedAt: CHECKED_IN_AT, completedAt: recorded };
    const source = sourceVisit({ visitEndDate: '2026-12-08T11:00:00' });

    expect(
      resolveTransitionTimes('COMPLETED', source, existing, CHECKED_IN_AT, 'UTC', NOW)
    ).toMatchObject({ completedAt: recorded });
  });

  it('should cancel at the end time, or now when there is none', () => {
    const ended = sourceVisit({ visitEndDate: '2026-12-08T11:00:00' });

    expect(
      resolveTransitionTimes('CANCELLED', ended, null, CHECKED_IN_AT, 'UTC', NOW)
    ).toMatchObject({ cancelledAt: new Date('2026-12-08T11:00:00.000Z'), completedAt: null });
    expect(
      resolveTransitionTimes('CANCELLED', sourceVisit(), null, CHECKED_IN_AT, 'UTC', NOW)
    ).toMatchObject({ cancelledAt: NOW });
  });

  it('should keep the consultation start of a Visit still In Consultation', () => {
    const started = new Date('2026-12-08T06:00:00.000Z');

    expect(
      resolveTransitionTimes(
        'IN_CONSULTATION',
        sourceVisit(),
        { ...noTimes, consultationStartedAt: started },
        CHECKED_IN_AT,
        'UTC',
        NOW
      )
    ).toEqual({ consultationStartedAt: started, completedAt: null, cancelledAt: null });
  });
});
