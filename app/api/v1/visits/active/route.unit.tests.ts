import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getActiveVisitQuery } from '@/app/api/lib/modules/visit/queries/get-active-visit-query';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';
import { GET } from './route';

vi.mock('@/app/api/lib/modules/visit/queries/get-active-visit-query', () => ({
  getActiveVisitQuery: vi.fn(),
}));
vi.mock('@/app/api/lib/utils/auth-helpers', () => ({
  requireTenantPermissions: vi.fn(),
  requireTenantSession: vi.fn(),
}));

const query = vi.mocked(getActiveVisitQuery);
const session = vi.mocked(requireTenantSession);
const permissions = vi.mocked(requireTenantPermissions);

const request = () => new NextRequest('http://localhost/api/v1/visits/active?patientId=7');

describe('GET Active Visit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    session.mockResolvedValue({ tenantId: 'tenant-a' } as never);
    permissions.mockResolvedValue(null);
    query.mockResolvedValue({ success: true, data: { id: 9 } as never });
  });

  it('should return 401 without a Session', async () => {
    session.mockResolvedValue(NextResponse.json({ message: 'Unauthorized' }, { status: 401 }));

    expect((await GET(request())).status).toBe(401);
    expect(permissions).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it('should return 403 without Visit read permission', async () => {
    permissions.mockResolvedValue(NextResponse.json({ message: 'Forbidden' }, { status: 403 }));

    expect((await GET(request())).status).toBe(403);
    expect(permissions).toHaveBeenCalledWith(expect.anything(), ['visit:read']);
    expect(query).not.toHaveBeenCalled();
  });

  it('should return the Active Visit for the session Tenant', async () => {
    const response = await GET(request());

    expect(query).toHaveBeenCalledWith('7', 'tenant-a');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { id: 9 } });
  });

  it('should return null when the Patient has no Active Visit', async () => {
    query.mockResolvedValue({ success: true, data: null });

    const response = await GET(request());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: null });
  });

  it('should map query failures to their status', async () => {
    query.mockResolvedValue({ success: false, errors: ['Patient not found'], status: 404 });

    const response = await GET(request());

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      message: 'Patient not found',
      errors: ['Patient not found'],
    });
  });
});
