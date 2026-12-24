import { StatusCodes } from 'http-status-codes';
import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getExportBrand } from '@/app/api/lib/export/export-brand';
import { createTherapistDayExport } from '@/app/api/lib/modules/appointment/export/therapist-day-export';
import { getTherapistDayScheduleQuery } from '@/app/api/lib/modules/appointment/queries/get-therapist-day-schedule-query';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';
import { GET } from './route';

vi.mock('@/app/api/lib/modules/appointment/appointment-doctor-scope', () => ({
  resolveAppointmentDoctorScope: vi.fn(async () => ({ restricted: false })),
}));
vi.mock('@/app/api/lib/export/export-brand', () => ({ getExportBrand: vi.fn() }));
vi.mock('@/app/api/lib/modules/appointment/export/therapist-day-export', () => ({
  createTherapistDayExport: vi.fn(),
}));
vi.mock('@/app/api/lib/modules/appointment/queries/get-therapist-day-schedule-query', () => ({
  getTherapistDayScheduleQuery: vi.fn(),
}));
vi.mock('@/app/api/lib/utils/auth-helpers', () => ({
  requireTenantPermissions: vi.fn(),
  requireTenantSession: vi.fn(),
}));

const createExport = vi.mocked(createTherapistDayExport);
const getSchedule = vi.mocked(getTherapistDayScheduleQuery);
const getBrand = vi.mocked(getExportBrand);
const requirePermissions = vi.mocked(requireTenantPermissions);
const requireSession = vi.mocked(requireTenantSession);

const tenantSession = { tenantId: 'tenant-1', session: { user: { id: 'admin-1' } } };
const brand = { organizationName: 'Dhathri Gram', organizationSubtitle: 'Ayurveda Medical Centre' };
const schedule = { slotDate: '2026-12-16', appointments: [] };

function request(search = '') {
  return new NextRequest(`http://localhost/api/v1/appointments/therapist-day/export${search}`);
}

describe('Therapist Day Schedule export route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireSession.mockResolvedValue(tenantSession as never);
    requirePermissions.mockResolvedValue(null);
    getBrand.mockResolvedValue(brand);
    getSchedule.mockResolvedValue({ success: true, data: schedule });
    createExport.mockResolvedValue({
      body: new Uint8Array([37, 80, 68, 70]),
      contentType: 'application/pdf',
      filename: 'therapist-day-schedule-2026-12-16.pdf',
    });
  });

  it('should return the auth response without reading the schedule', async () => {
    requireSession.mockResolvedValue(
      NextResponse.json({ message: 'Unauthorized' }, { status: StatusCodes.UNAUTHORIZED })
    );

    const response = await GET(request('?format=pdf&slotDate=16-12-2026'));

    expect(response.status).toBe(StatusCodes.UNAUTHORIZED);
    expect(getSchedule).not.toHaveBeenCalled();
  });

  it('should return forbidden without appointment:export', async () => {
    requirePermissions.mockResolvedValue(
      NextResponse.json({ message: 'Forbidden' }, { status: StatusCodes.FORBIDDEN })
    );

    const response = await GET(request('?format=pdf&slotDate=16-12-2026'));

    expect(requirePermissions).toHaveBeenCalledWith(tenantSession, ['appointment:export']);
    expect(response.status).toBe(StatusCodes.FORBIDDEN);
    expect(getSchedule).not.toHaveBeenCalled();
  });

  it('should reject an unsupported format before reading the schedule', async () => {
    const response = await GET(request('?format=csv&slotDate=16-12-2026'));

    expect(response.status).toBe(StatusCodes.BAD_REQUEST);
    await expect(response.json()).resolves.toEqual({
      message: 'Validation failed',
      errors: ['Export format must be excel or pdf'],
    });
    expect(getSchedule).not.toHaveBeenCalled();
  });

  it('should read every Therapist when none is picked and return the PDF attachment', async () => {
    const response = await GET(request('?format=pdf&slotDate=16-12-2026'));

    expect(getSchedule).toHaveBeenCalledWith(
      { slotDate: '16-12-2026', therapistIds: undefined },
      'tenant-1',
      { restricted: false }
    );
    expect(createExport).toHaveBeenCalledWith('pdf', schedule, brand);
    expect(response.status).toBe(StatusCodes.OK);
    expect(response.headers.get('Content-Type')).toBe('application/pdf');
    expect(response.headers.get('Content-Disposition')).toBe(
      'attachment; filename="therapist-day-schedule-2026-12-16.pdf"'
    );
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([37, 80, 68, 70]));
  });

  it('should pass repeated and comma-separated Therapist ids through', async () => {
    await GET(request('?format=excel&slotDate=16-12-2026&therapistId=8&therapistId=3,5'));

    expect(getSchedule).toHaveBeenCalledWith(
      { slotDate: '16-12-2026', therapistIds: ['8', '3', '5'] },
      'tenant-1',
      { restricted: false }
    );
    expect(createExport).toHaveBeenCalledWith('excel', schedule, brand);
  });

  it('should return validation errors without writing a file', async () => {
    getSchedule.mockResolvedValue({ success: false, errors: ['Therapist 41 is Invalid.'] });

    const response = await GET(request('?format=pdf&slotDate=16-12-2026&therapistId=41'));

    expect(response.status).toBe(StatusCodes.BAD_REQUEST);
    await expect(response.json()).resolves.toEqual({
      message: 'Validation failed',
      errors: ['Therapist 41 is Invalid.'],
    });
    expect(createExport).not.toHaveBeenCalled();
  });

  it('should return a conflict when the day is too large to export', async () => {
    getSchedule.mockResolvedValue({
      success: false,
      errors: [
        'Too many Appointments on this day to export (1000). Download one Therapist at a time.',
      ],
      status: StatusCodes.CONFLICT,
    });

    const response = await GET(request('?format=pdf&slotDate=16-12-2026'));

    expect(response.status).toBe(StatusCodes.CONFLICT);
    await expect(response.json()).resolves.toEqual({
      message: 'Conflict',
      errors: [
        'Too many Appointments on this day to export (1000). Download one Therapist at a time.',
      ],
    });
    expect(createExport).not.toHaveBeenCalled();
  });

  it('should return an internal error when the file cannot be written', async () => {
    createExport.mockRejectedValue(new Error('render failed'));

    const response = await GET(request('?format=pdf&slotDate=16-12-2026'));

    expect(response.status).toBe(StatusCodes.INTERNAL_SERVER_ERROR);
    await expect(response.json()).resolves.toEqual({ message: 'Internal Server Error' });
  });
});
