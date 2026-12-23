import { StatusCodes } from 'http-status-codes';
import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { recordServerEvent } from '@/app/api/lib/analytics/server-analytics';
import { createDoctorCustomScheduleCommand } from '@/app/api/lib/modules/doctor-custom-schedule/commands/create-doctor-custom-schedule-command';
import { getDoctorCustomSchedulesQuery } from '@/app/api/lib/modules/doctor-custom-schedule/queries/get-doctor-custom-schedules-query';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';
import { GET, POST } from './route';

vi.mock('@/app/api/lib/analytics/server-analytics', () => ({
  recordServerEvent: vi.fn(),
  analyticsActorFromSession: vi.fn(),
}));
vi.mock(
  '@/app/api/lib/modules/doctor-custom-schedule/commands/create-doctor-custom-schedule-command',
  () => ({ createDoctorCustomScheduleCommand: vi.fn() })
);
vi.mock(
  '@/app/api/lib/modules/doctor-custom-schedule/queries/get-doctor-custom-schedules-query',
  () => ({ getDoctorCustomSchedulesQuery: vi.fn() })
);
vi.mock('@/app/api/lib/utils/auth-helpers', () => ({
  requireTenantPermissions: vi.fn(),
  requireTenantSession: vi.fn(),
}));

const list = vi.mocked(getDoctorCustomSchedulesQuery);
const create = vi.mocked(createDoctorCustomScheduleCommand);
const requirePermissions = vi.mocked(requireTenantPermissions);
const tenantSession = { tenantId: 'tenant-1', session: { user: { id: 'user-1' } } };
const saved = { id: 5, fromDate: '2026-12-10', toDate: '2026-12-12', rotaDetails: [] };
const url = 'http://localhost/api/v1/doctor-custom-schedules';
const get = (query = '') => GET(new NextRequest(`${url}${query}`));
const post = (body: string) => POST(new NextRequest(url, { method: 'POST', body }));

describe('Doctor custom schedules route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(requireTenantSession).mockResolvedValue(tenantSession as never);
    requirePermissions.mockResolvedValue(null);
    list.mockResolvedValue({ success: true, data: [saved as never], total: 11 });
  });

  it('should list a page with the filters and the Tenant of the Session', async () => {
    const response = await get(
      '?page=2&limit=5&doctorId=7&fromDate=2026-12-01&toDate=2026-12-31&tenantId=other'
    );
    expect(list).toHaveBeenCalledWith({
      page: 2,
      limit: 5,
      doctorId: '7',
      tenantId: 'tenant-1',
      toDate: '2026-12-31',
      fromDate: '2026-12-01',
    });
    await expect(response.json()).resolves.toEqual({
      data: [saved],
      meta: { total: 11, totalPages: 3, pageSize: 5, pageNumber: 2 },
    });
    expect(requirePermissions).toHaveBeenCalledWith(tenantSession, ['doctor-schedule:read']);
  });

  it('should use default paging for missing or invalid values and cap the limit', async () => {
    await get('?page=abc&limit=-1');
    expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, limit: 10 }));

    await get('?limit=5000');
    expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, limit: 999 }));
  });

  it('should return 400 for filters the query refuses', async () => {
    const errors = ['From date must be a valid date'];
    list.mockResolvedValue({ success: false, errors });
    const response = await get('?fromDate=tomorrow');
    expect(response.status).toBe(StatusCodes.BAD_REQUEST);
    await expect(response.json()).resolves.toEqual({ message: 'Validation failed', errors });
  });

  it('should create with doctor-schedule:create', async () => {
    create.mockResolvedValue({ success: true, data: saved as never });
    const response = await post('{"type":"LEAVE"}');
    expect(response.status).toBe(StatusCodes.CREATED);
    await expect(response.json()).resolves.toEqual({ data: saved });
    expect(create).toHaveBeenCalledWith({ type: 'LEAVE' }, 'tenant-1');
    expect(requirePermissions).toHaveBeenCalledWith(tenantSession, ['doctor-schedule:create']);
    expect(recordServerEvent).toHaveBeenCalledWith(
      undefined,
      'schedule_changed',
      expect.objectContaining({ action: 'created', schedule_kind: 'doctor_custom' })
    );
  });

  it('should not read or create without the permission', async () => {
    requirePermissions.mockImplementation(async () =>
      NextResponse.json({ message: 'Forbidden' }, { status: StatusCodes.FORBIDDEN })
    );
    expect((await get()).status).toBe(StatusCodes.FORBIDDEN);
    expect((await post('{}')).status).toBe(StatusCodes.FORBIDDEN);
    expect(list).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('should return 400 for invalid JSON and for a refused Custom Schedule', async () => {
    const invalidJson = await post('{');
    expect(invalidJson.status).toBe(StatusCodes.BAD_REQUEST);
    await expect(invalidJson.json()).resolves.toEqual({
      message: 'Request body must be valid JSON',
    });
    expect(create).not.toHaveBeenCalled();

    const errors = ['Doctor rota is required'];
    create.mockResolvedValue({ success: false, errors });
    const refused = await post('{}');
    expect(refused.status).toBe(StatusCodes.BAD_REQUEST);
    await expect(refused.json()).resolves.toEqual({ message: 'Validation failed', errors });
    expect(recordServerEvent).not.toHaveBeenCalled();
  });
});
