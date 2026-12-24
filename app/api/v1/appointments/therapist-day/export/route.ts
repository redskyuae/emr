import { StatusCodes } from 'http-status-codes';
import { type NextRequest, NextResponse } from 'next/server';

import { getExportBrand } from '@/app/api/lib/export/export-brand';
import type { AppointmentExportFormat } from '@/app/api/lib/modules/appointment/export/appointment-export';
import { createTherapistDayExport } from '@/app/api/lib/modules/appointment/export/therapist-day-export';
import { resolveAppointmentDoctorScope } from '@/app/api/lib/modules/appointment/appointment-doctor-scope';
import { getTherapistDayScheduleQuery } from '@/app/api/lib/modules/appointment/queries/get-therapist-day-schedule-query';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';
import type { DownloadTherapistDayExportResponse } from './types';

export const runtime = 'nodejs';

function parseExportFormat(value: string | null): AppointmentExportFormat | null {
  return value === 'excel' || value === 'pdf' ? value : null;
}

function responseBody(bytes: Uint8Array): DownloadTherapistDayExportResponse {
  const body = new Uint8Array(bytes.byteLength);
  body.set(bytes);
  return body.buffer;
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
        { message: 'Validation failed', errors: ['Export format must be excel or pdf'] },
        { status: StatusCodes.BAD_REQUEST }
      );
    }

    const therapistIds = searchParams
      .getAll('therapistId')
      .flatMap((value) => value.split(','))
      .map((value) => value.trim())
      .filter(Boolean);
    const doctorScope = await resolveAppointmentDoctorScope(
      tenantSession.session.user.id,
      tenantSession.tenantId
    );
    const queryResult = await getTherapistDayScheduleQuery(
      {
        slotDate: searchParams.get('slotDate') ?? undefined,
        therapistIds: therapistIds.length > 0 ? therapistIds : undefined,
      },
      tenantSession.tenantId,
      doctorScope
    );

    if (!queryResult.success) {
      const status = queryResult.status ?? StatusCodes.BAD_REQUEST;

      return NextResponse.json(
        {
          message: status === StatusCodes.CONFLICT ? 'Conflict' : 'Validation failed',
          errors: queryResult.errors,
        },
        { status }
      );
    }

    const file = await createTherapistDayExport(format, queryResult.data, await getExportBrand());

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
