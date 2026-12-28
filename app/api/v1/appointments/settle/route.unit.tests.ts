import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { settleAppointmentsCommand } from '@/app/api/lib/modules/appointment/commands/settle-appointments-command';
import { GET } from './route';

vi.mock('@/app/api/lib/modules/appointment/commands/settle-appointments-command', () => ({
  settleAppointmentsCommand: vi.fn(),
}));

const settle = vi.mocked(settleAppointmentsCommand);
const SECRET = 'cron-secret-for-tests';

function request(authorization?: string) {
  return new Request('http://localhost/api/v1/appointments/settle', {
    headers: authorization ? { authorization } : {},
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.stubEnv('CRON_SECRET', SECRET);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('Settle Appointments route', () => {
  it('should refuse every call while CRON_SECRET is not set', async () => {
    vi.stubEnv('CRON_SECRET', '');

    const response = await GET(request('Bearer '));

    expect(response.status).toBe(503);
    expect(settle).not.toHaveBeenCalled();
  });

  it.each([undefined, 'Bearer wrong', SECRET, `Bearer ${SECRET}x`])(
    'should refuse the authorization %s',
    async (authorization) => {
      const response = await GET(request(authorization));

      expect(response.status).toBe(401);
      expect(settle).not.toHaveBeenCalled();
    }
  );

  it('should settle as of now and return the counts', async () => {
    const data = { tenants: 1, noShows: 2, checkedIn: 0, completed: 1, failedTenants: 0 };
    settle.mockResolvedValue({ success: true, data });

    const response = await GET(request(`Bearer ${SECRET}`));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data });
    expect(settle.mock.calls[0][0].now).toBeInstanceOf(Date);
  });

  it('should answer 500 without the error message when the database is unreachable', async () => {
    settle.mockRejectedValue(new Error('connect ECONNREFUSED with Patient Asha'));

    const response = await GET(request(`Bearer ${SECRET}`));

    expect(response.status).toBe(500);
    const body = JSON.stringify(await response.json());
    expect(body).toContain('Settling Appointments failed. It will run again.');
    expect(body).not.toContain('Asha');
  });
});
