import { NextRequest, NextResponse } from 'next/server';
import { StatusCodes } from 'http-status-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { importChargeItemsCommand } from '@/app/api/lib/modules/charge-item/commands/import-charge-items-command';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';
import { POST } from './route';

vi.mock('@/app/api/lib/modules/charge-item/commands/import-charge-items-command', () => ({
  importChargeItemsCommand: vi.fn(),
}));
vi.mock('@/app/api/lib/utils/auth-helpers', () => ({
  requireTenantPermissions: vi.fn(),
  requireTenantSession: vi.fn(),
}));

const importCommand = vi.mocked(importChargeItemsCommand);
const requirePermissions = vi.mocked(requireTenantPermissions);
const tenantSession = { tenantId: 'tenant-1', session: { user: { id: 'user-1' } } };
const result = { rows: [], created: 1, dryRun: false, linkedTreatments: 0 };

const post = (body: string) =>
  POST(new NextRequest('http://localhost/api/v1/charge-items/import', { method: 'POST', body }));

describe('Charge Item import route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(requireTenantSession).mockResolvedValue(tenantSession as never);
    requirePermissions.mockResolvedValue(null);
    importCommand.mockResolvedValue({ success: true, data: result });
  });

  it('should refuse a user without charge-item:create', async () => {
    requirePermissions.mockResolvedValue(
      NextResponse.json({ message: 'Forbidden' }, { status: StatusCodes.FORBIDDEN })
    );

    expect((await post('{}')).status).toBe(403);
    expect(requirePermissions).toHaveBeenCalledWith(tenantSession, ['charge-item:create']);
    expect(importCommand).not.toHaveBeenCalled();
  });

  it('should reject a body that is not JSON', async () => {
    const response = await post('{');

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ message: 'Request body must be valid JSON' });
  });

  it('should answer 201 for an import and 200 for a dry run', async () => {
    const saved = await post('{"rows":[{}]}');
    expect(saved.status).toBe(201);
    await expect(saved.json()).resolves.toEqual({ data: result });
    expect(importCommand).toHaveBeenCalledWith({ rows: [{}] }, 'tenant-1');

    importCommand.mockResolvedValue({ success: true, data: { ...result, dryRun: true } });
    expect((await post('{}')).status).toBe(200);
  });

  it('should map validation and conflict failures', async () => {
    importCommand.mockResolvedValue({ success: false, errors: ['Rows are required'] });
    const invalid = await post('{}');
    expect(invalid.status).toBe(400);
    await expect(invalid.json()).resolves.toEqual({
      message: 'Validation failed',
      errors: ['Rows are required'],
    });

    importCommand.mockResolvedValue({ success: false, errors: ['Taken'], status: 409 });
    expect((await post('{}')).status).toBe(409);
  });
});
