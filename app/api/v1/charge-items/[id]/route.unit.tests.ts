import { NextRequest, NextResponse } from 'next/server';
import { StatusCodes } from 'http-status-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { deleteChargeItemCommand } from '@/app/api/lib/modules/charge-item/commands/delete-charge-item-command';
import { updateChargeItemCommand } from '@/app/api/lib/modules/charge-item/commands/update-charge-item-command';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';
import { DELETE, PUT } from './route';

vi.mock('@/app/api/lib/analytics/access-master-event', () => ({
  recordMasterRecordChanged: vi.fn(),
}));
vi.mock('@/app/api/lib/modules/charge-item/queries/get-charge-item-by-id-query', () => ({
  getChargeItemByIdQuery: vi.fn(),
}));
vi.mock('@/app/api/lib/modules/charge-item/commands/delete-charge-item-command', () => ({
  deleteChargeItemCommand: vi.fn(),
}));
vi.mock('@/app/api/lib/modules/charge-item/commands/update-charge-item-command', () => ({
  updateChargeItemCommand: vi.fn(),
}));
vi.mock('@/app/api/lib/utils/auth-helpers', () => ({
  requireTenantPermissions: vi.fn(),
  requireTenantSession: vi.fn(),
}));

const deleteCommand = vi.mocked(deleteChargeItemCommand);
const updateCommand = vi.mocked(updateChargeItemCommand);
const requirePermissions = vi.mocked(requireTenantPermissions);
const tenantSession = { tenantId: 'tenant-1', session: { user: { id: 'user-1' } } };

const context = { params: Promise.resolve({ id: '9' }) };
const url = 'http://localhost/api/v1/charge-items/9';
const put = () => PUT(new NextRequest(url, { method: 'PUT', body: '{"code":"OIL"}' }), context);
const remove = () => DELETE(new NextRequest(url, { method: 'DELETE' }), context);

describe('Charge Item update and delete routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(requireTenantSession).mockResolvedValue(tenantSession as never);
    requirePermissions.mockResolvedValue(null);
    deleteCommand.mockResolvedValue({ success: true, data: { id: 9 } as never });
    updateCommand.mockResolvedValue({ success: true, data: { id: 9 } as never });
  });

  it.each([
    ['update', put],
    ['delete', remove],
  ])('should refuse a user without charge-item:%s', async (action, send) => {
    requirePermissions.mockResolvedValue(
      NextResponse.json({ message: 'Forbidden' }, { status: StatusCodes.FORBIDDEN })
    );

    expect((await send()).status).toBe(403);
    expect(requirePermissions).toHaveBeenCalledWith(tenantSession, [`charge-item:${action}`]);
    expect(updateCommand).not.toHaveBeenCalled();
    expect(deleteCommand).not.toHaveBeenCalled();
  });

  it('should update and delete within the Tenant of the Session', async () => {
    expect((await put()).status).toBe(200);
    expect(updateCommand).toHaveBeenCalledWith('9', 'tenant-1', { code: 'OIL' });

    expect((await remove()).status).toBe(204);
    expect(deleteCommand).toHaveBeenCalledWith('9', 'tenant-1');
  });
});
