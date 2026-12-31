import { NextRequest, NextResponse } from 'next/server';
import { StatusCodes } from 'http-status-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createChargeItemCommand } from '@/app/api/lib/modules/charge-item/commands/create-charge-item-command';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';
import { POST } from './route';

vi.mock('@/app/api/lib/analytics/access-master-event', () => ({
  recordMasterRecordChanged: vi.fn(),
}));
vi.mock('@/app/api/lib/modules/charge-item/queries/get-charge-items-query', () => ({
  getChargeItemsQuery: vi.fn(),
}));
vi.mock('@/app/api/lib/modules/charge-item/commands/create-charge-item-command', () => ({
  createChargeItemCommand: vi.fn(),
}));
vi.mock('@/app/api/lib/utils/auth-helpers', () => ({
  requireTenantPermissions: vi.fn(),
  requireTenantSession: vi.fn(),
}));

const createCommand = vi.mocked(createChargeItemCommand);
const requirePermissions = vi.mocked(requireTenantPermissions);
const tenantSession = { tenantId: 'tenant-1', session: { user: { id: 'user-1' } } };

const post = (body: string) =>
  POST(new NextRequest('http://localhost/api/v1/charge-items', { method: 'POST', body }));

describe('Charge Item create route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(requireTenantSession).mockResolvedValue(tenantSession as never);
    requirePermissions.mockResolvedValue(null);
    createCommand.mockResolvedValue({ success: true, data: { id: 9 } as never });
  });

  it('should refuse a user without charge-item:create', async () => {
    requirePermissions.mockResolvedValue(
      NextResponse.json({ message: 'Forbidden' }, { status: StatusCodes.FORBIDDEN })
    );

    expect((await post('{}')).status).toBe(403);
    expect(requirePermissions).toHaveBeenCalledWith(tenantSession, ['charge-item:create']);
    expect(createCommand).not.toHaveBeenCalled();
  });

  it('should create the Charge Item in the Tenant of the Session', async () => {
    const response = await post('{"code":"OIL"}');

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({ data: { id: 9 } });
    expect(createCommand).toHaveBeenCalledWith({ code: 'OIL' }, 'tenant-1');
  });
});
