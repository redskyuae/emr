import { describe, expect, it } from 'vitest';

import { describeSourceSync } from './source-sync-badge';

const now = new Date('2026-12-24T06:00:00Z');

describe('describeSourceSync', () => {
  it('should say when nothing was synced yet', () => {
    expect(describeSourceSync(null, 'Asia/Kolkata', now)).toEqual({
      tone: 'none',
      label: 'Not synced yet',
    });
  });

  it('should show the time of a successful sync on the Tenant clock', () => {
    const lastSyncedOn = '2026-12-24T05:12:00Z';
    const status = {
      lastSyncedOn,
      lastSucceededOn: lastSyncedOn,
      lastOutcome: 'SUCCEEDED' as const,
    };

    expect(describeSourceSync(status, 'Asia/Kolkata', now)).toEqual({
      tone: 'success',
      label: 'Last sync succeeded · Today, 10:42',
    });
  });

  it('should decide what today is on the Tenant clock, not in UTC', () => {
    // 23:30 on the 23rd in Kolkata, although 24 December has begun there by `now`.
    const lastSyncedOn = new Date('2026-12-23T18:00:00Z');
    const status = {
      lastSyncedOn,
      lastSucceededOn: lastSyncedOn,
      lastOutcome: 'SUCCEEDED' as const,
    };

    expect(describeSourceSync(status, 'Asia/Kolkata', now).label).toBe(
      'Last sync succeeded · 23 Dec 2026, 23:30'
    );
  });

  it('should show a failed sync with the last success, if there was one', () => {
    const failed = { lastOutcome: 'FAILED' as const, lastSyncedOn: '2026-12-24T05:12:00Z' };

    expect(
      describeSourceSync(
        { ...failed, lastSucceededOn: '2026-12-24T04:00:00Z' },
        'Asia/Kolkata',
        now
      )
    ).toEqual({
      tone: 'failed',
      label: 'Last sync failed · Today, 10:42 · Last success Today, 09:30',
    });
    expect(
      describeSourceSync({ ...failed, lastSucceededOn: null }, 'Asia/Kolkata', now).label
    ).toBe('Last sync failed · Today, 10:42');
  });
});
