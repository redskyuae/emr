import { StatusCodes } from 'http-status-codes';
import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { deleteAppointmentCommand } from '@/app/api/lib/modules/appointment/commands/delete-appointment-command';
import { updateAppointmentCommand } from '@/app/api/lib/modules/appointment/commands/update-appointment-command';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';
import { DELETE, PUT } from './route';

vi.mock('@/app/api/lib/modules/appointment/queries/get-appointment-by-id-query', () => ({
  getAppointmentByIdQuery: vi.fn(),
}));
vi.mock('@/app/api/lib/modules/appointment/commands/update-appointment-command', () => ({
  updateAppointmentCommand: vi.fn(),
}));
vi.mock('@/app/api/lib/modules/appointment/commands/delete-appointment-command', () => ({
  deleteAppointmentCommand: vi.fn(),
}));
vi.mock('@/app/api/lib/utils/auth-helpers', () => ({
  requireTenantPermissions: vi.fn(),
  requireTenantSession: vi.fn(),
}));

const updateAppointment = vi.mocked(updateAppointmentCommand);
const deleteAppointment = vi.mocked(deleteAppointmentCommand);
const requirePermissions = vi.mocked(requireTenantPermissions);
const requireSession = vi.mocked(requireTenantSession);
const tenantSession = { tenantId: 'tenant-1' };
const context = { params: Promise.resolve({ id: '12' }) };
const payload = { bookingPath: 'PROCEDURE', roomId: 4, doctorId: null };

function putRequest(body: string = JSON.stringify(payload)) {
  return new NextRequest('http://localhost/api/v1/appointments/12', { method: 'PUT', body });
}

function deleteRequest() {
  return new NextRequest('http://localhost/api/v1/appointments/12', { method: 'DELETE' });
}

beforeEach(() => {
  vi.clearAllMocks();
  requireSession.mockResolvedValue(tenantSession as never);
  requirePermissions.mockResolvedValue(null);
});

describe('Update Appointment route', () => {
  it('should update the Appointment in the active Tenant', async () => {
    updateAppointment.mockResolvedValue({ success: true, data: { id: 12 } as never });

    const response = await PUT(putRequest(), context);

    expect(response.status).toBe(StatusCodes.OK);
    await expect(response.json()).resolves.toEqual({ data: { id: 12 } });
    expect(requirePermissions).toHaveBeenCalledWith(tenantSession, ['appointment:update']);
    expect(updateAppointment).toHaveBeenCalledWith('12', payload, 'tenant-1');
  });

  it('should reject an invalid JSON body', async () => {
    const response = await PUT(putRequest('{invalid'), context);

    expect(response.status).toBe(StatusCodes.BAD_REQUEST);
    await expect(response.json()).resolves.toEqual({ message: 'Request body must be valid JSON' });
    expect(updateAppointment).not.toHaveBeenCalled();
  });

  it('should return exact conflict details from the command', async () => {
    const error = 'The selected Room is already booked for this time.';
    updateAppointment.mockResolvedValue({
      success: false,
      status: StatusCodes.CONFLICT,
      errors: [error],
    });

    const response = await PUT(putRequest(), context);

    expect(response.status).toBe(StatusCodes.CONFLICT);
    await expect(response.json()).resolves.toEqual({ message: error, errors: [error] });
  });
});

describe('Delete Appointment route', () => {
  it('should delete the Appointment in the active Tenant', async () => {
    deleteAppointment.mockResolvedValue({ success: true, data: { id: 12 } });

    const response = await DELETE(deleteRequest(), context);

    expect(response.status).toBe(StatusCodes.NO_CONTENT);
    expect(requirePermissions).toHaveBeenCalledWith(tenantSession, ['appointment:delete']);
    expect(deleteAppointment).toHaveBeenCalledWith('12', 'tenant-1');
  });

  it('should map a missing Appointment to not found', async () => {
    deleteAppointment.mockResolvedValue({
      success: false,
      status: StatusCodes.NOT_FOUND,
      errors: ['Appointment 12 was not found.'],
    });

    const response = await DELETE(deleteRequest(), context);

    expect(response.status).toBe(StatusCodes.NOT_FOUND);
    await expect(response.json()).resolves.toEqual({
      message: 'Appointment not found',
      errors: ['Appointment 12 was not found.'],
    });
  });
});

describe('Appointment write access', () => {
  it.each([
    ['PUT', () => PUT(putRequest(), context)],
    ['DELETE', () => DELETE(deleteRequest(), context)],
  ])('should stop %s without a Session or the Permission', async (_method, send) => {
    requireSession.mockResolvedValueOnce(
      NextResponse.json({ message: 'Unauthorized' }, { status: StatusCodes.UNAUTHORIZED })
    );
    expect((await send()).status).toBe(StatusCodes.UNAUTHORIZED);

    requirePermissions.mockResolvedValueOnce(
      NextResponse.json({ message: 'Forbidden' }, { status: StatusCodes.FORBIDDEN })
    );
    expect((await send()).status).toBe(StatusCodes.FORBIDDEN);

    expect(updateAppointment).not.toHaveBeenCalled();
    expect(deleteAppointment).not.toHaveBeenCalled();
  });
});
