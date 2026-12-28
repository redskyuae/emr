import { StatusCodes } from 'http-status-codes';
import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { setAppointmentTreatmentCommand } from '@/app/api/lib/modules/appointment/commands/set-appointment-treatment-command';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';
import { PUT } from './route';

vi.mock('@/app/api/lib/modules/appointment/commands/set-appointment-treatment-command', () => ({
  setAppointmentTreatmentCommand: vi.fn(),
}));
vi.mock('@/app/api/lib/utils/auth-helpers', () => ({
  requireTenantPermissions: vi.fn(),
  requireTenantSession: vi.fn(),
}));

const command = vi.mocked(setAppointmentTreatmentCommand);
const requirePermissions = vi.mocked(requireTenantPermissions);
const session = { tenantId: 'tenant-1', session: { user: { id: 'user-1' } } };

function put(body: string) {
  return PUT(
    new NextRequest('http://localhost/api/v1/appointments/10/treatment', { method: 'PUT', body }),
    { params: Promise.resolve({ id: '10' }) }
  );
}

describe('PUT /api/v1/appointments/{id}/treatment', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(requireTenantSession).mockResolvedValue(session as never);
    requirePermissions.mockResolvedValue(null);
  });

  it('should set the Treatment as the signed-in user', async () => {
    command.mockResolvedValue({ success: true, data: { id: 10 } as never });

    const response = await put('{"treatmentId":41}');

    expect(response.status).toBe(StatusCodes.OK);
    expect(await response.json()).toEqual({ data: { id: 10 } });
    expect(command).toHaveBeenCalledWith('10', { treatmentId: 41 }, 'user-1', 'tenant-1');
    expect(requirePermissions).toHaveBeenCalledWith(session, [
      'appointment:read',
      'patient-treatment-plan:assign',
    ]);
  });

  it('should stop without the Permissions', async () => {
    requirePermissions.mockResolvedValue(
      NextResponse.json({ message: 'Forbidden' }, { status: StatusCodes.FORBIDDEN })
    );

    expect((await put('{"treatmentId":41}')).status).toBe(StatusCodes.FORBIDDEN);
    expect(command).not.toHaveBeenCalled();
  });

  it('should refuse invalid JSON', async () => {
    const response = await put('{');

    expect(response.status).toBe(StatusCodes.BAD_REQUEST);
    expect(await response.json()).toEqual({ message: 'Request body must be valid JSON' });
  });

  it.each([
    [undefined, StatusCodes.BAD_REQUEST, 'Validation failed'],
    [StatusCodes.NOT_FOUND, StatusCodes.NOT_FOUND, 'Appointment not found'],
    [StatusCodes.FORBIDDEN, StatusCodes.FORBIDDEN, 'the reason'],
    [StatusCodes.CONFLICT, StatusCodes.CONFLICT, 'the reason'],
  ])('should map a failure with status %s', async (status, expected, message) => {
    command.mockResolvedValue({ success: false, errors: ['the reason'], status });

    const response = await put('{"treatmentId":41}');

    expect(response.status).toBe(expected);
    expect(await response.json()).toEqual({ message, errors: ['the reason'] });
  });
});
