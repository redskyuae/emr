import { StatusCodes } from 'http-status-codes';
import { type NextRequest, NextResponse } from 'next/server';

import { getExportBrand } from '@/app/api/lib/export/export-brand';
import {
  createAppointmentExport,
  type AppointmentExportFormat,
} from '@/app/api/lib/modules/appointment/export/appointment-export';
import { filterAppointmentsForDayView } from '@/app/api/lib/modules/appointment/appointment-day-view';
import { resolveAppointmentDoctorScope } from '@/app/api/lib/modules/appointment/appointment-doctor-scope';
import { getAppointmentsQuery } from '@/app/api/lib/modules/appointment/queries/get-appointments-query';
import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';

export const runtime = 'nodejs';

const EXPORT_LIMIT = 999;

function parseExportFormat(value: string | null): AppointmentExportFormat | null {
  return value === 'excel' || value === 'pdf' ? value : null;
}

function responseBody(bytes: Uint8Array) {
  const body = new Uint8Array(bytes.byteLength);
  body.set(bytes);
  return body.buffer;
}

function shortFilterValue(value: string) {
  const normalized = value.replaceAll('"', "'");
  return normalized.length > 48 ? `${normalized.slice(0, 45)}...` : normalized;
}

function getFilterSummary(searchParams: URLSearchParams, appointments: Appointment[]) {
  const parts: string[] = [];
  const doctorId = searchParams.get('doctorId')?.trim();
  const therapistId = searchParams.get('therapistId')?.trim();
  const patientId = searchParams.get('patientId')?.trim();
  const statusId = searchParams.get('appointmentStatusId')?.trim();
  const query = searchParams.get('query')?.trim();

  if (doctorId) {
    const doctor = appointments.find((appointment) => appointment.doctor?.id === Number(doctorId));
    parts.push(`Doctor ${shortFilterValue(doctor?.doctor?.name ?? `#${doctorId}`)}`);
  }

  if (therapistId) {
    const appointment = appointments.find((item) => item.therapist?.id === Number(therapistId));
    parts.push(`Therapist ${shortFilterValue(appointment?.therapist?.name ?? `#${therapistId}`)}`);
  }

  if (patientId) {
    const appointment = appointments.find((item) => item.patient.id === Number(patientId));
    const patientName = appointment
      ? `${appointment.patient.firstName} ${appointment.patient.lastName}`.trim()
      : `#${patientId}`;
    parts.push(`Patient ${shortFilterValue(patientName)}`);
  }

  if (statusId) {
    const appointment = appointments.find((item) => item.appointmentStatus.id === Number(statusId));
    parts.push(`Status ${shortFilterValue(appointment?.appointmentStatus.name ?? `#${statusId}`)}`);
  }

  if (query) {
    parts.push(`Search "${shortFilterValue(query)}"`);
  }

  return parts.length > 0 ? parts.join(' · ') : 'none';
}

export async function GET(request: NextRequest) {
  try {
    const tenantSession = await requireTenantSession();

    if (tenantSession instanceof Response) {
      return tenantSession;
    }

    const permissionResponse = await requireTenantPermissions(tenantSession, [
      'appointment:export',
    ]);

    if (permissionResponse) {
      return permissionResponse;
    }

    const searchParams = request.nextUrl.searchParams;
    const format = parseExportFormat(searchParams.get('format'));

    if (!format) {
      return NextResponse.json(
        {
          message: 'Validation failed',
          errors: ['Export format must be excel or pdf'],
        },
        { status: StatusCodes.BAD_REQUEST }
      );
    }

    const slotDate = searchParams.get('slotDate')?.trim() || undefined;
    const fromDate = searchParams.get('fromDate')?.trim() || undefined;
    const statusCategories = searchParams
      .getAll('statusCategory')
      .flatMap((value) => value.split(','))
      .map((value) => value.trim())
      .filter(Boolean);
    const doctorScope = await resolveAppointmentDoctorScope(
      tenantSession.session.user.id,
      tenantSession.tenantId
    );
    const queryResult = await getAppointmentsQuery({
      tenantId: tenantSession.tenantId,
      doctorScope,
      filters: {
        slotDate,
        fromDate,
        doctorId: searchParams.get('doctorId')?.trim() || undefined,
        therapistId: searchParams.get('therapistId')?.trim() || undefined,
        patientId: searchParams.get('patientId')?.trim() || undefined,
        appointmentStatusId: searchParams.get('appointmentStatusId')?.trim() || undefined,
        statusCategories: statusCategories.length > 0 ? statusCategories : undefined,
        query: searchParams.get('query')?.trim() || undefined,
        page: 1,
        limit: EXPORT_LIMIT,
      },
    });

    if (!queryResult.success) {
      return NextResponse.json(
        { message: 'Validation failed', errors: queryResult.errors },
        { status: queryResult.status ?? StatusCodes.BAD_REQUEST }
      );
    }

    if (!('total' in queryResult)) {
      return NextResponse.json(
        { message: 'Internal Server Error' },
        { status: StatusCodes.INTERNAL_SERVER_ERROR }
      );
    }

    if (queryResult.total > queryResult.data.length) {
      return NextResponse.json(
        {
          message: 'Conflict',
          errors: [`Too many Appointments to export (${queryResult.total}). Narrow the filters.`],
        },
        { status: StatusCodes.CONFLICT }
      );
    }

    const reportDate = slotDate ?? fromDate ?? queryResult.data[0]?.slotDate ?? 'schedule';
    // The categories asked for are the ones on screen, a past day's No Shows among them.
    const appointments =
      statusCategories.length > 0
        ? queryResult.data
        : filterAppointmentsForDayView(queryResult.data);
    const filterSummary = getFilterSummary(searchParams, queryResult.data);
    const file = await createAppointmentExport(
      format,
      appointments,
      reportDate,
      filterSummary,
      await getExportBrand()
    );

    return new Response(responseBody(file.body), {
      status: StatusCodes.OK,
      headers: {
        'Cache-Control': 'private, no-store',
        'Content-Disposition': `attachment; filename="${file.filename}"`,
        'Content-Type': file.contentType,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return NextResponse.json(
      { message: 'Internal Server Error' },
      { status: StatusCodes.INTERNAL_SERVER_ERROR }
    );
  }
}
