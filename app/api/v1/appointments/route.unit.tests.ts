import { StatusCodes } from 'http-status-codes';
import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { resolveAppointmentDoctorScope } from '@/app/api/lib/modules/appointment/appointment-doctor-scope';
import { createAppointmentCommand } from '@/app/api/lib/modules/appointment/commands/create-appointment-command';
import { getAppointmentsQuery } from '@/app/api/lib/modules/appointment/queries/get-appointments-query';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';
import { GET, POST } from './route';
import { recordLifecycleEvent } from '@/app/api/lib/analytics/lifecycle-event-recorder';

vi.mock('@/app/api/lib/modules/appointment/appointment-doctor-scope', () => ({
  resolveAppointmentDoctorScope: vi.fn(async () => ({ restricted: false })),
}));
vi.mock('@/app/api/lib/analytics/lifecycle-event-recorder', () => ({
  recordLifecycleEvent: vi.fn(),
}));
vi.mock('@/app/api/lib/modules/appointment/commands/create-appointment-command', () => ({
  createAppointmentCommand: vi.fn(),
}));
vi.mock('@/app/api/lib/modules/appointment/queries/get-appointments-query', () => ({
  getAppointmentsQuery: vi.fn(),
}));
vi.mock('@/app/api/lib/utils/auth-helpers', () => ({
  requireTenantPermissions: vi.fn(),
  requireTenantSession: vi.fn(),
}));

const createAppointment = vi.mocked(createAppointmentCommand);
const getAppointments = vi.mocked(getAppointmentsQuery);
const requirePermissions = vi.mocked(requireTenantPermissions);
const requireSession = vi.mocked(requireTenantSession);

const tenantSession = {
  tenantId: 'tenant-1',
  session: { user: { id: 'admin-1' } },
};

const payload = {
  bookingPath: 'CONSULTATION',
  doctorId: 1,
  appointmentModeId: 2,
  appointmentTypeId: 3,
  appointmentReasonId: 4,
  patientId: 5,
  slotDate: '31-12-2099',
  doctorRotaId: 6,
  slotTimes: ['09:00'],
};

function jsonRequest(body: unknown) {
  return new NextRequest('http://localhost/api/v1/appointments', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

function getRequest(search = '') {
  return new NextRequest(`http://localhost/api/v1/appointments${search}`);
}

function recordedProperties() {
  const [, , , buildProperties] = vi.mocked(recordLifecycleEvent).mock.calls[0];
  return buildProperties();
}

describe('Appointments route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireSession.mockResolvedValue(tenantSession as never);
    requirePermissions.mockResolvedValue(null);
    createAppointment.mockResolvedValue({
      success: true,
      data: {
        id: 10,
        tenantId: 'tenant-1',
        bookingNumber: 'APT-1001',
        slotDate: '31-12-2099',
        startTime: '09:00',
        endTime: '09:15',
        bookingPath: 'CONSULTATION',
        rotaName: 'Morning',
        doctorRotaId: 6,
        cancelledAt: null,
        appointmentCancelledReason: null,
        remarks: null,
        rescheduleReason: null,
        notesForTherapist: null,
        createdOn: new Date('2099-12-01T00:00:00.000Z'),
        doctor: { id: 1, name: 'Dr. Meera' },
        patient: {
          id: 5,
          mrn: 'MRN-1001',
          firstName: 'Asha',
          lastName: 'Rao',
          phone: '9876543210',
          registrationStatus: 'registered',
        },
        appointmentMode: { id: 2, name: 'In-person', code: 'INP' },
        appointmentType: { id: 3, name: 'Consultation', code: 'CONS' },
        appointmentReason: { id: 4, name: 'Follow-up', code: 'FUP' },
        appointmentStatus: { id: 7, name: 'Scheduled', code: 'SCH', category: 'scheduled' },
        slots: [{ slotTime: '09:00', status: 'Booked' }],
        treatment: null,
        treatmentSession: null,
      },
      timeZone: 'Asia/Kolkata',
    });
    getAppointments.mockResolvedValue({
      success: true,
      data: [
        {
          id: 10,
          tenantId: 'tenant-1',
          bookingNumber: 'APT-1001',
          slotDate: '31-12-2099',
          startTime: '09:00',
          endTime: '09:15',
          bookingPath: 'CONSULTATION',
          rotaName: 'Morning',
          doctorRotaId: 6,
          cancelledAt: null,
          appointmentCancelledReason: null,
          remarks: null,
          rescheduleReason: null,
          notesForTherapist: null,
          createdOn: new Date('2099-12-01T00:00:00.000Z'),
          doctor: { id: 1, name: 'Dr. Meera' },
          patient: {
            id: 5,
            mrn: 'MRN-1001',
            firstName: 'Asha',
            lastName: 'Rao',
            phone: '9876543210',
            registrationStatus: 'registered',
          },
          appointmentMode: { id: 2, name: 'In-person', code: 'INP' },
          appointmentType: { id: 3, name: 'Consultation', code: 'CONS' },
          appointmentReason: { id: 4, name: 'Follow-up', code: 'FUP' },
          appointmentStatus: { id: 7, name: 'Scheduled', code: 'SCH', category: 'scheduled' },
          slots: [{ slotTime: '09:00', status: 'Booked' }],
          treatment: null,
          treatmentSession: null,
        },
      ],
      total: 1,
    });
  });

  describe('GET', () => {
    it('should return an auth response without calling the query', async () => {
      requireSession.mockResolvedValue(
        NextResponse.json({ message: 'Unauthorized' }, { status: StatusCodes.UNAUTHORIZED })
      );

      const response = await GET(getRequest());

      expect(response.status).toBe(StatusCodes.UNAUTHORIZED);
      expect(getAppointments).not.toHaveBeenCalled();
    });

    it('should parse the filter query parameters', async () => {
      await GET(
        getRequest(
          '?slotDate=16-07-2026&fromDate=17-07-2026&doctorId=3&therapistId=8&appointmentStatusId=9&statusCategory=SCHEDULED&statusCategory=CONFIRMED&query=rao'
        )
      );

      expect(getAppointments).toHaveBeenCalledWith({
        tenantId: 'tenant-1',
        doctorScope: { restricted: false },
        filters: {
          slotDate: '16-07-2026',
          fromDate: '17-07-2026',
          doctorId: '3',
          therapistId: '8',
          patientId: undefined,
          appointmentStatusId: '9',
          statusCategories: ['SCHEDULED', 'CONFIRMED'],
          query: 'rao',
          page: 1,
          limit: 10,
        },
      });
    });

    it('should treat blank filters as absent so the query can default the date', async () => {
      await GET(getRequest('?slotDate=&fromDate=&doctorId=&therapistId=&appointmentStatusId='));

      expect(getAppointments).toHaveBeenCalledWith({
        tenantId: 'tenant-1',
        doctorScope: { restricted: false },
        filters: expect.objectContaining({
          slotDate: undefined,
          fromDate: undefined,
          doctorId: undefined,
          therapistId: undefined,
          appointmentStatusId: undefined,
        }),
      });
    });

    it('should accept search as an alias for query', async () => {
      await GET(getRequest('?search=asha'));

      expect(getAppointments).toHaveBeenCalledWith({
        tenantId: 'tenant-1',
        doctorScope: { restricted: false },
        filters: expect.objectContaining({ query: 'asha' }),
      });
    });

    it('should narrow the list to the Doctor the signed-in user is limited to', async () => {
      const doctorScope = { restricted: true as const, doctorId: 3 };
      vi.mocked(resolveAppointmentDoctorScope).mockResolvedValueOnce(doctorScope);

      await GET(getRequest());

      expect(resolveAppointmentDoctorScope).toHaveBeenCalledWith('admin-1', 'tenant-1');
      expect(getAppointments).toHaveBeenCalledWith(expect.objectContaining({ doctorScope }));
    });

    it('should clamp paging parameters', async () => {
      await GET(getRequest('?page=0&limit=5000'));

      expect(getAppointments).toHaveBeenCalledWith({
        tenantId: 'tenant-1',
        doctorScope: { restricted: false },
        filters: expect.objectContaining({ page: 1, limit: 999 }),
      });
    });

    it('should return the paginated envelope', async () => {
      const response = await GET(getRequest('?limit=10'));

      expect(response.status).toBe(StatusCodes.OK);
      await expect(response.json()).resolves.toMatchObject({
        data: [{ id: 10, bookingNumber: 'APT-1001' }],
        meta: { total: 1, totalPages: 1, pageSize: 10, pageNumber: 1 },
      });
    });

    it('should report zero total pages when there are no Appointments', async () => {
      getAppointments.mockResolvedValue({ success: true, data: [], total: 0 });

      const response = await GET(getRequest());

      await expect(response.json()).resolves.toMatchObject({ meta: { totalPages: 0 } });
    });

    it('should map a query validation failure to 400', async () => {
      getAppointments.mockResolvedValue({
        success: false,
        errors: ['Appointment status ID must be positive'],
      });

      const response = await GET(getRequest('?appointmentStatusId=0'));

      expect(response.status).toBe(StatusCodes.BAD_REQUEST);
      await expect(response.json()).resolves.toMatchObject({
        errors: ['Appointment status ID must be positive'],
      });
    });
  });

  describe('POST', () => {
    it('should return an auth response without reading the request body', async () => {
      requireSession.mockResolvedValue(
        NextResponse.json({ message: 'Unauthorized' }, { status: StatusCodes.UNAUTHORIZED })
      );

      const response = await POST(jsonRequest(payload));

      expect(response.status).toBe(StatusCodes.UNAUTHORIZED);
      expect(requirePermissions).not.toHaveBeenCalled();
      expect(createAppointment).not.toHaveBeenCalled();
    });

    it('should require Appointment create permission before reading the request body', async () => {
      requirePermissions.mockResolvedValue(
        NextResponse.json({ message: 'Forbidden' }, { status: StatusCodes.FORBIDDEN })
      );

      const response = await POST(jsonRequest(payload));

      expect(response.status).toBe(StatusCodes.FORBIDDEN);
      expect(requirePermissions).toHaveBeenCalledWith(tenantSession, ['appointment:create']);
      expect(createAppointment).not.toHaveBeenCalled();
    });

    it('should reject invalid JSON', async () => {
      const request = new NextRequest('http://localhost/api/v1/appointments', {
        method: 'POST',
        body: '{',
      });

      const response = await POST(request);

      expect(response.status).toBe(StatusCodes.BAD_REQUEST);
      await expect(response.json()).resolves.toEqual({
        message: 'Request body must be valid JSON',
      });
    });

    it('should call the command with parsed body and tenant id', async () => {
      const response = await POST(jsonRequest(payload));

      expect(response.status).toBe(StatusCodes.CREATED);
      expect(createAppointment).toHaveBeenCalledWith(payload, 'tenant-1');
      await expect(response.json()).resolves.toMatchObject({
        data: { id: 10, bookingNumber: 'APT-1001' },
      });
      expect(requirePermissions).toHaveBeenCalledTimes(1);
      expect(recordLifecycleEvent).toHaveBeenCalledTimes(1);
      expect(recordLifecycleEvent).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        'appointment_booked',
        expect.any(Function)
      );
      expect(recordedProperties()).toMatchObject({
        booking_path: 'CONSULTATION',
        patient_kind: 'existing',
      });
    });

    it('should require read permission for an existing-Plan Procedure selection', async () => {
      const procedurePayload = {
        bookingPath: 'PROCEDURE',
        patientId: 5,
        slotDate: '31-12-2099',
        startTime: '09:00',
        endTime: '10:00',
        patientTreatmentPlanId: 20,
        patientTreatmentPlanSessionId: 21,
      };

      await POST(jsonRequest(procedurePayload));

      expect(requirePermissions).toHaveBeenNthCalledWith(1, tenantSession, ['appointment:create']);
      expect(requirePermissions).toHaveBeenNthCalledWith(2, tenantSession, [
        'patient-treatment-plan:read',
      ]);
      expect(createAppointment).toHaveBeenCalledWith(procedurePayload, 'tenant-1');
    });

    it('should reject a Procedure request that mixes existing-Plan and catalogue selectors', async () => {
      const procedurePayload = {
        bookingPath: 'PROCEDURE',
        patientId: 5,
        slotDate: '31-12-2099',
        startTime: '09:00',
        endTime: '10:00',
        patientTreatmentPlanId: 20,
        patientTreatmentPlanSessionId: 21,
        treatmentId: 400,
      };

      const response = await POST(jsonRequest(procedurePayload));

      expect(response.status).toBe(StatusCodes.BAD_REQUEST);
      await expect(response.json()).resolves.toEqual({
        message: 'Validation failed',
        errors: [
          'Procedure selection must identify exactly one Patient Treatment Plan Session or catalogue Treatment.',
        ],
      });
      expect(requirePermissions).toHaveBeenCalledTimes(1);
      expect(createAppointment).not.toHaveBeenCalled();
    });

    it('should reject a Procedure request with a Plan id but no Plan Session id', async () => {
      const procedurePayload = {
        bookingPath: 'PROCEDURE',
        patientId: 5,
        slotDate: '31-12-2099',
        startTime: '09:00',
        endTime: '10:00',
        patientTreatmentPlanId: 20,
      };

      const response = await POST(jsonRequest(procedurePayload));

      expect(response.status).toBe(StatusCodes.BAD_REQUEST);
      await expect(response.json()).resolves.toMatchObject({
        message: 'Validation failed',
      });
      expect(requirePermissions).toHaveBeenCalledTimes(1);
      expect(createAppointment).not.toHaveBeenCalled();
    });

    it('should reject a Procedure request with a Plan Session id but no Plan id', async () => {
      const procedurePayload = {
        bookingPath: 'PROCEDURE',
        patientId: 5,
        slotDate: '31-12-2099',
        startTime: '09:00',
        endTime: '10:00',
        patientTreatmentPlanSessionId: 21,
      };

      const response = await POST(jsonRequest(procedurePayload));

      expect(response.status).toBe(StatusCodes.BAD_REQUEST);
      expect(requirePermissions).toHaveBeenCalledTimes(1);
      expect(createAppointment).not.toHaveBeenCalled();
    });

    it('should require assign permission for a catalogue Procedure selection', async () => {
      const procedurePayload = {
        bookingPath: 'PROCEDURE',
        patientId: 5,
        slotDate: '31-12-2099',
        startTime: '09:00',
        endTime: '10:00',
        treatmentId: 400,
        totalSessions: 6,
      };

      await POST(jsonRequest(procedurePayload));

      expect(requirePermissions).toHaveBeenNthCalledWith(2, tenantSession, [
        'patient-treatment-plan:assign',
      ]);
      expect(createAppointment).toHaveBeenCalledWith(procedurePayload, 'tenant-1');
    });

    it('should not run the Appointment command when a path-specific permission is absent', async () => {
      requirePermissions
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(
          NextResponse.json({ message: 'Forbidden' }, { status: StatusCodes.FORBIDDEN })
        );
      const procedurePayload = {
        bookingPath: 'PROCEDURE',
        patientId: 5,
        slotDate: '31-12-2099',
        startTime: '09:00',
        endTime: '10:00',
        treatmentId: 400,
      };

      const response = await POST(jsonRequest(procedurePayload));

      expect(response.status).toBe(StatusCodes.FORBIDDEN);
      expect(createAppointment).not.toHaveBeenCalled();
    });

    it('should include patient matches on conflict responses', async () => {
      const patientMatches = [
        {
          id: 8,
          mrn: 'MRN-1008',
          firstName: 'Asha',
          lastName: 'Rao',
          phone: '9876543210',
          isActive: true,
          registrationStatus: 'registered' as const,
        },
      ];
      createAppointment.mockResolvedValue({
        success: false,
        status: StatusCodes.CONFLICT,
        errors: ['Potential Patient match found. Retry with patientId.'],
        patientMatches,
      });

      const response = await POST(jsonRequest(payload));

      expect(response.status).toBe(StatusCodes.CONFLICT);
      await expect(response.json()).resolves.toEqual({
        message: 'Conflict',
        errors: ['Potential Patient match found. Retry with patientId.'],
        patientMatches,
      });
      expect(recordLifecycleEvent).not.toHaveBeenCalled();
    });
  });
});
