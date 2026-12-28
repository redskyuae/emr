import { beforeEach, describe, expect, it, vi } from 'vitest';

import { tenantRepository } from '../../tenant/repository/tenant-repository';
import { appointmentStatusSyncRepository } from '../repository/appointment-status-sync-repository';
import { settleAppointmentsCommand } from './settle-appointments-command';

vi.mock('../../tenant/repository/tenant-repository', () => ({
  tenantRepository: { getActiveTenantTimeZones: vi.fn() },
}));
vi.mock('../repository/appointment-status-sync-repository', () => ({
  appointmentStatusSyncRepository: { settleAppointments: vi.fn() },
}));

const getTenants = vi.mocked(tenantRepository.getActiveTenantTimeZones);
const settle = vi.mocked(appointmentStatusSyncRepository.settleAppointments);
const logError = vi.fn();
const now = new Date('2026-12-28T04:00:00Z');

beforeEach(() => {
  vi.resetAllMocks();
});

describe('settleAppointmentsCommand', () => {
  it('should settle each Tenant as of its own calendar date and add the counts up', async () => {
    getTenants.mockResolvedValue([
      { id: 'kochi', timeZone: 'Asia/Kolkata' },
      { id: 'los-angeles', timeZone: 'America/Los_Angeles' },
    ]);
    settle
      .mockResolvedValueOnce({ noShows: 3, checkedIn: 1, completed: 2 })
      .mockResolvedValueOnce({ noShows: 1, checkedIn: 0, completed: 4 });

    const result = await settleAppointmentsCommand({ now }, { logError });

    expect(settle.mock.calls).toEqual([
      ['kochi', '2026-12-28'],
      ['los-angeles', '2026-12-27'],
    ]);
    expect(result).toEqual({
      success: true,
      data: { tenants: 2, noShows: 4, checkedIn: 1, completed: 6, failedTenants: 0 },
    });
    expect(logError).not.toHaveBeenCalled();
  });

  it('should carry on with the other Tenants when one fails', async () => {
    getTenants.mockResolvedValue([
      { id: 'bad-zone', timeZone: 'Not/AZone' },
      { id: 'bad-database', timeZone: 'Asia/Kolkata' },
      { id: 'good', timeZone: 'Asia/Kolkata' },
    ]);
    settle
      .mockRejectedValueOnce(new Error('connection lost'))
      .mockResolvedValueOnce({ noShows: 1, checkedIn: 0, completed: 0 });

    const result = await settleAppointmentsCommand({ now }, { logError });

    expect(result).toMatchObject({
      success: true,
      data: { tenants: 3, noShows: 1, failedTenants: 2 },
    });
    expect(logError.mock.calls.map(([record]) => record.tenantId)).toEqual([
      'bad-zone',
      'bad-database',
    ]);
  });

  it('should touch nothing when the time is not valid', async () => {
    const result = await settleAppointmentsCommand({ now: new Date('nonsense') }, { logError });

    expect(result).toMatchObject({ success: false, status: 400 });
    expect(getTenants).not.toHaveBeenCalled();
    expect(settle).not.toHaveBeenCalled();
  });
});
