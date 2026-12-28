import { StatusCodes } from 'http-status-codes';
import { NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getSourceSyncStatusQuery } from '@/app/api/lib/modules/source-sync/queries/get-source-sync-status-query';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';
import { GET } from './route';

vi.mock('@/app/api/lib/modules/source-sync/queries/get-source-sync-status-query', () => ({
  getSourceSyncStatusQuery: vi.fn(),
}));
vi.mock('@/app/api/lib/utils/auth-helpers', () => ({
  requireTenantPermissions: vi.fn(),
  requireTenantSession: vi.fn(),
}));

const query = vi.mocked(getSourceSyncStatusQuery);
const requireSession = vi.mocked(requireTenantSession);
const requirePermissions = vi.mocked(requireTenantPermissions);
const session = { tenantId: 'tenant-1', session: { user: { id: 'user-1' } } };

describe('GET /api/v1/source-sync/status', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    requireSession.mockResolvedValue(session as never);
    requirePermissions.mockResolvedValue(null);
  });

  it('should return the status of the Tenant in the Session', async () => {
    query.mockResolvedValue({
      success: true,
      data: {
        lastOutcome: 'SUCCEEDED',
        lastSyncedOn: new Date('2026-12-24T05:10:00Z'),
        lastSucceededOn: new Date('2026-12-24T05:10:00Z'),
      },
    });

    const response = await GET();

    expect(query).toHaveBeenCalledWith('tenant-1');
    expect(requirePermissions).toHaveBeenCalledWith(session, ['appointment:read']);
    expect(await response.json()).toEqual({
      data: {
        lastOutcome: 'SUCCEEDED',
        lastSyncedOn: '2026-12-24T05:10:00.000Z',
        lastSucceededOn: '2026-12-24T05:10:00.000Z',
      },
    });
  });

  it('should not read the status without appointment:read', async () => {
    requirePermissions.mockResolvedValue(
      NextResponse.json({ message: 'Forbidden' }, { status: StatusCodes.FORBIDDEN })
    );

    expect((await GET()).status).toBe(StatusCodes.FORBIDDEN);
    expect(query).not.toHaveBeenCalled();
  });
});
