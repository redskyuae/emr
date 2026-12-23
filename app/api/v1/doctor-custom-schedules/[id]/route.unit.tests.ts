import { StatusCodes } from 'http-status-codes';
import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { recordServerEvent } from '@/app/api/lib/analytics/server-analytics';
import { deleteDoctorCustomScheduleCommand } from '@/app/api/lib/modules/doctor-custom-schedule/commands/delete-doctor-custom-schedule-command';
import { updateDoctorCustomScheduleCommand } from '@/app/api/lib/modules/doctor-custom-schedule/commands/update-doctor-custom-schedule-command';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';
import { DELETE, PUT } from './route';

vi.mock('@/app/api/lib/analytics/server-analytics', () => ({
  recordServerEvent: vi.fn(),
  analyticsActorFromSession: vi.fn(),
}));
vi.mock(
  '@/app/api/lib/modules/doctor-custom-schedule/commands/delete-doctor-custom-schedule-command',
  () => ({ deleteDoctorCustomScheduleCommand: vi.fn() })
);
vi.mock(
  '@/app/api/lib/modules/doctor-custom-schedule/commands/update-doctor-custom-schedule-command',
  () => ({ updateDoctorCustomScheduleCommand: vi.fn() })
);
vi.mock(
  '@/app/api/lib/modules/doctor-custom-schedule/queries/get-doctor-custom-schedule-by-id-query',
  () => ({ getDoctorCustomScheduleByIdQuery: vi.fn() })
);
vi.mock('@/app/api/lib/utils/auth-helpers', () => ({
  requireTenantPermissions: vi.fn(),
  requireTenantSession: vi.fn(),
}));

const remove = vi.mocked(deleteDoctorCustomScheduleCommand);
const update = vi.mocked(updateDoctorCustomScheduleCommand);
const requirePermissions = vi.mocked(requireTenantPermissions);
const tenantSession = { tenantId: 'tenant-1', session: { user: { id: 'user-1' } } };
const context = { params: Promise.resolve({ id: '5' }) };
const saved = { id: 5, fromDate: '2026-12-10', toDate: '2026-12-12', rotaDetails: [] } as never;
const request = (method: string, body?: string) =>
  new NextRequest('http://localhost/api/v1/doctor-custom-schedules/5', { method, body });

describe('Doctor custom schedule route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(requireTenantSession).mockResolvedValue(tenantSession as never);
    requirePermissions.mockResolvedValue(null);
  });

  it('should delete with doctor-schedule:update and return no content', async () => {
    remove.mockResolvedValue({ success: true, data: saved });
    const response = await DELETE(request('DELETE'), context);
    expect(response.status).toBe(StatusCodes.NO_CONTENT);
    expect(remove).toHaveBeenCalledWith('5', 'tenant-1');
    expect(requirePermissions).toHaveBeenCalledWith(tenantSession, ['doctor-schedule:update']);
    expect(recordServerEvent).toHaveBeenCalledWith(undefined, 'schedule_changed', {
      action: 'deleted',
      span_days: 3,
      rota_count: 0,
      schedule_kind: 'doctor_custom',
    });
  });

  it('should not change anything without the permission', async () => {
    requirePermissions.mockResolvedValue(
      NextResponse.json({ message: 'Forbidden' }, { status: StatusCodes.FORBIDDEN })
    );
    expect((await DELETE(request('DELETE'), context)).status).toBe(StatusCodes.FORBIDDEN);
    expect((await PUT(request('PUT', '{}'), context)).status).toBe(StatusCodes.FORBIDDEN);
    expect(remove).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('should return 400 for invalid JSON', async () => {
    const response = await PUT(request('PUT', '{'), context);
    expect(response.status).toBe(StatusCodes.BAD_REQUEST);
    await expect(response.json()).resolves.toEqual({ message: 'Request body must be valid JSON' });
    expect(update).not.toHaveBeenCalled();
  });

  it('should use the error as the message for a conflict', async () => {
    const error = 'A Custom Schedule that is over cannot be changed.';
    update.mockResolvedValue({ success: false, status: StatusCodes.CONFLICT, errors: [error] });
    const response = await PUT(request('PUT', '{}'), context);
    expect(response.status).toBe(StatusCodes.CONFLICT);
    await expect(response.json()).resolves.toEqual({ message: error, errors: [error] });
    expect(recordServerEvent).not.toHaveBeenCalled();
  });
});
