import { StatusCodes } from 'http-status-codes';
import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { recordServerEvent } from '@/app/api/lib/analytics/server-analytics';
import { saveRegularDoctorScheduleCommand } from '@/app/api/lib/modules/doctor-schedule/commands/save-regular-doctor-schedule-command';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';
import { PUT } from './route';

vi.mock('@/app/api/lib/analytics/server-analytics', () => ({
  recordServerEvent: vi.fn(),
  analyticsActorFromSession: vi.fn(),
}));
vi.mock(
  '@/app/api/lib/modules/doctor-schedule/commands/save-regular-doctor-schedule-command',
  () => ({ saveRegularDoctorScheduleCommand: vi.fn() })
);
vi.mock('@/app/api/lib/utils/auth-helpers', () => ({
  requireTenantPermissions: vi.fn(),
  requireTenantSession: vi.fn(),
}));

const save = vi.mocked(saveRegularDoctorScheduleCommand);
const requireSession = vi.mocked(requireTenantSession);
const requirePermissions = vi.mocked(requireTenantPermissions);
const tenantSession = { tenantId: 'tenant-1', session: { user: { id: 'user-1' } } };
const saved = {
  id: 5,
  slotFromDate: '2026-12-10',
  slotToDate: '2026-12-12',
  rotaDetails: [{ rotaId: 1 }],
};
const request = (body: string) =>
  new NextRequest('http://localhost/api/v1/doctor-schedules/regular', { method: 'PUT', body });

describe('Regular Doctor schedule route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireSession.mockResolvedValue(tenantSession as never);
    requirePermissions.mockResolvedValue(null);
  });

  it('should save with both permissions for the Tenant of the Session', async () => {
    save.mockResolvedValue({ success: true, data: saved as never });
    const response = await PUT(request('{"doctorId":7}'));
    expect(response.status).toBe(StatusCodes.OK);
    await expect(response.json()).resolves.toEqual({ data: saved });
    expect(save).toHaveBeenCalledWith({ doctorId: 7 }, 'tenant-1');
    expect(requirePermissions).toHaveBeenCalledWith(tenantSession, [
      'doctor-schedule:create',
      'doctor-schedule:update',
    ]);
    expect(recordServerEvent).toHaveBeenCalledWith(
      undefined,
      'schedule_changed',
      expect.objectContaining({ action: 'updated', schedule_kind: 'doctor' })
    );
  });

  it('should not save without a Session or the permissions', async () => {
    requireSession.mockResolvedValueOnce(
      NextResponse.json({ message: 'Unauthorized' }, { status: StatusCodes.UNAUTHORIZED })
    );
    expect((await PUT(request('{}'))).status).toBe(StatusCodes.UNAUTHORIZED);

    requirePermissions.mockResolvedValue(
      NextResponse.json({ message: 'Forbidden' }, { status: StatusCodes.FORBIDDEN })
    );
    expect((await PUT(request('{}'))).status).toBe(StatusCodes.FORBIDDEN);
    expect(save).not.toHaveBeenCalled();
  });

  it('should return 400 for invalid JSON', async () => {
    const response = await PUT(request('{'));
    expect(response.status).toBe(StatusCodes.BAD_REQUEST);
    await expect(response.json()).resolves.toEqual({ message: 'Request body must be valid JSON' });
    expect(save).not.toHaveBeenCalled();
  });

  it('should return the errors with the status of the command, or 400', async () => {
    const errors = ['Slot from date cannot be in the past.'];
    save.mockResolvedValueOnce({ success: false, errors });
    const invalid = await PUT(request('{}'));
    expect(invalid.status).toBe(StatusCodes.BAD_REQUEST);
    await expect(invalid.json()).resolves.toEqual({ message: 'Validation failed', errors });

    save.mockResolvedValueOnce({ success: false, errors, status: StatusCodes.CONFLICT });
    expect((await PUT(request('{}'))).status).toBe(StatusCodes.CONFLICT);
    expect(recordServerEvent).not.toHaveBeenCalled();
  });

  it('should return 500 without details when saving fails unexpectedly', async () => {
    save.mockRejectedValue(new Error('connection lost'));
    const response = await PUT(request('{}'));
    expect(response.status).toBe(StatusCodes.INTERNAL_SERVER_ERROR);
    await expect(response.json()).resolves.toEqual({ message: 'Internal Server Error' });
  });
});
