import { StatusCodes } from 'http-status-codes';
import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { deleteAppointmentCommand } from '@/app/api/lib/modules/appointment/commands/delete-appointment-command';
import { updateAppointmentCommand } from '@/app/api/lib/modules/appointment/commands/update-appointment-command';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';
import { DELETE, PATCH } from './route';

vi.mock('@/app/api/lib/modules/appointment/appointment-doctor-scope', () => ({
  resolveAppointmentDoctorScope: vi.fn(),
}));
vi.mock('@/app/api/lib/modules/appointment/queries/get-appointment-by-id-query', () => ({
  getAppointmentByIdQuery: vi.fn(),
}));
vi.mock('@/app/api/lib/modules/appointment/commands/delete-appointment-command', () => ({
  deleteAppointmentCommand: vi.fn(),
}));
vi.mock('@/app/api/lib/modules/appointment/commands/update-appointment-command', () => ({
  updateAppointmentCommand: vi.fn(),
}));
vi.mock('@/app/api/lib/utils/auth-helpers', () => ({
  requireTenantPermissions: vi.fn(),
  requireTenantSession: vi.fn(),
}));

const update = vi.mocked(updateAppointmentCommand);
const remove = vi.mocked(deleteAppointmentCommand);
const url = 'http://localhost/api/v1/appointments/10';
const context = { params: Promise.resolve({ id: '10' }) };

const patch = (body: string) => PATCH(new NextRequest(url, { method: 'PATCH', body }), context);
const del = () => DELETE(new NextRequest(url, { method: 'DELETE' }), context);

/** Signs in a user who lacks the given Permissions. */
function lacking(...missing: string[]) {
  vi.mocked(requireTenantPermissions).mockImplementation(async (_session, names) =>
    names.some((name) => missing.includes(name))
      ? NextResponse.json({ message: 'Forbidden' }, { status: StatusCodes.FORBIDDEN })
      : null
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireTenantSession).mockResolvedValue({
    tenantId: 'tenant-1',
    session: { user: { id: 'user-1' } },
  } as never);
  lacking();
});

describe('PATCH /api/v1/appointments/{id}', () => {
  it.each([
    [true, []],
    [false, ['appointment:reassign-therapist']],
  ])('should edit, with Therapist Reassignment allowed: %s', async (canReassign, missing) => {
    lacking(...missing);
    update.mockResolvedValue({ success: true, data: { id: 10 } as never });

    const response = await patch('{"remarks":"Note"}');

    expect(response.status).toBe(StatusCodes.OK);
    expect(await response.json()).toEqual({ data: { id: 10 } });
    expect(update).toHaveBeenCalledWith(
      '10',
      { remarks: 'Note' },
      { userId: 'user-1', canReassignTherapist: canReassign },
      'tenant-1'
    );
  });

  it('should stop without appointment:update', async () => {
    lacking('appointment:update');

    expect((await patch('{"remarks":"Note"}')).status).toBe(StatusCodes.FORBIDDEN);
    expect(update).not.toHaveBeenCalled();
  });

  it('should refuse invalid JSON', async () => {
    const response = await patch('{');

    expect(response.status).toBe(StatusCodes.BAD_REQUEST);
    expect(await response.json()).toEqual({ message: 'Request body must be valid JSON' });
  });

  it.each([
    [undefined, StatusCodes.BAD_REQUEST, 'Validation failed'],
    [StatusCodes.NOT_FOUND, StatusCodes.NOT_FOUND, 'Appointment not found'],
    [StatusCodes.FORBIDDEN, StatusCodes.FORBIDDEN, 'the reason'],
    [StatusCodes.CONFLICT, StatusCodes.CONFLICT, 'the reason'],
  ])('should map a failure with status %s', async (status, expected, message) => {
    update.mockResolvedValue({ success: false, errors: ['the reason'], status });

    const response = await patch('{"remarks":"Note"}');

    expect(response.status).toBe(expected);
    expect(await response.json()).toEqual({ message, errors: ['the reason'] });
  });
});

describe('DELETE /api/v1/appointments/{id}', () => {
  it('should delete as the signed-in user', async () => {
    remove.mockResolvedValue({ success: true, data: { id: 10 } });

    expect((await del()).status).toBe(StatusCodes.NO_CONTENT);
    expect(remove).toHaveBeenCalledWith('10', 'user-1', 'tenant-1');
  });

  it('should stop without appointment:delete', async () => {
    lacking('appointment:delete');

    expect((await del()).status).toBe(StatusCodes.FORBIDDEN);
    expect(remove).not.toHaveBeenCalled();
  });

  it('should say why the Appointment was not deleted', async () => {
    remove.mockResolvedValue({ success: false, errors: ['why'], status: StatusCodes.CONFLICT });

    const response = await del();

    expect(response.status).toBe(StatusCodes.CONFLICT);
    expect(await response.json()).toEqual({ message: 'why', errors: ['why'] });
  });
});
