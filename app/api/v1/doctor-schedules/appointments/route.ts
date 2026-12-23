import { StatusCodes } from 'http-status-codes';
import { type NextRequest, NextResponse } from 'next/server';
import type { ListDoctorScheduleAppointmentsResponse } from './types';

import { getDoctorScheduleAppointmentsQuery } from '@/app/api/lib/modules/doctor-schedule/queries/get-doctor-schedule-appointments-query';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';

export async function GET(request: NextRequest) {
  try {
    const tenantSession = await requireTenantSession();

    if (tenantSession instanceof Response) {
      return tenantSession;
    }

    // Names Patients, so seeing Doctor Schedules is not enough.
    const permissionResponse = await requireTenantPermissions(tenantSession, [
      'appointment:read',
      'doctor-schedule:read',
    ]);

    if (permissionResponse) {
      return permissionResponse;
    }

    const { searchParams } = request.nextUrl;
    const result = await getDoctorScheduleAppointmentsQuery({
      tenantId: tenantSession.tenantId,
      toDate: searchParams.get('toDate') ?? undefined,
      doctorId: searchParams.get('doctorId') ?? undefined,
      fromDate: searchParams.get('fromDate') ?? undefined,
      outsideHours: searchParams.get('outsideHours') ?? undefined,
    });

    if (!result.success) {
      return NextResponse.json(
        { message: 'Validation failed', errors: result.errors },
        { status: result.status ?? StatusCodes.BAD_REQUEST }
      );
    }

    return NextResponse.json<ListDoctorScheduleAppointmentsResponse>({ data: result.data });
  } catch {
    return NextResponse.json(
      { message: 'Internal Server Error' },
      { status: StatusCodes.INTERNAL_SERVER_ERROR }
    );
  }
}
