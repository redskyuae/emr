import { StatusCodes } from 'http-status-codes';
import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getDoctorScheduleAppointmentsQuery } from '@/app/api/lib/modules/doctor-schedule/queries/get-doctor-schedule-appointments-query';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';
import { GET } from './route';

vi.mock(
  '@/app/api/lib/modules/doctor-schedule/queries/get-doctor-schedule-appointments-query',
  () => ({ getDoctorScheduleAppointmentsQuery: vi.fn() })
);
vi.mock('@/app/api/lib/utils/auth-helpers', () => ({
  requireTenantPermissions: vi.fn(),
  requireTenantSession: vi.fn(),
}));

const query = vi.mocked(getDoctorScheduleAppointmentsQuery);
const requirePermissions = vi.mocked(requireTenantPermissions);
const tenantSession = { tenantId: 'tenant-1' };
const url = 'http://localhost/api/v1/doctor-schedules/appointments';

describe('Doctor schedule appointments route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(requireTenantSession).mockResolvedValue(tenantSession as never);
    requirePermissions.mockResolvedValue(null);
    query.mockResolvedValue({ success: true, data: [], total: 0 });
  });

  it('should pass the query params with the Tenant of the Session', async () => {
    const response = await GET(new NextRequest(`${url}?outsideHours=true&tenantId=other`));
    await expect(response.json()).resolves.toEqual({ data: [] });
    expect(query).toHaveBeenCalledWith({
      tenantId: 'tenant-1',
      toDate: undefined,
      doctorId: undefined,
      fromDate: undefined,
      outsideHours: 'true',
    });
  });

  it('should require permission to see Appointments as well as Doctor Schedules', async () => {
    requirePermissions.mockResolvedValue(
      NextResponse.json({ message: 'Forbidden' }, { status: StatusCodes.FORBIDDEN })
    );
    const response = await GET(new NextRequest(url));
    expect(response.status).toBe(StatusCodes.FORBIDDEN);
    expect(requirePermissions).toHaveBeenCalledWith(tenantSession, [
      'appointment:read',
      'doctor-schedule:read',
    ]);
    expect(query).not.toHaveBeenCalled();
  });
});
