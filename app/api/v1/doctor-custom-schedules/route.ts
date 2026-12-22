import { StatusCodes } from 'http-status-codes';
import { type NextRequest, NextResponse } from 'next/server';
import type { ListDoctorCustomSchedulesResponse, SaveDoctorCustomScheduleResponse } from './types';

import { customScheduleChangedProperties } from '@/app/api/lib/analytics/access-schedule-event';
import {
  analyticsActorFromSession,
  recordServerEvent,
} from '@/app/api/lib/analytics/server-analytics';
import { createDoctorCustomScheduleCommand } from '@/app/api/lib/modules/doctor-custom-schedule/commands/create-doctor-custom-schedule-command';
import { getDoctorCustomSchedulesQuery } from '@/app/api/lib/modules/doctor-custom-schedule/queries/get-doctor-custom-schedules-query';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';
import { parsePositiveInteger } from '@/app/api/lib/utils/parser';

export async function GET(request: NextRequest) {
  try {
    const tenantSession = await requireTenantSession();

    if (tenantSession instanceof Response) {
      return tenantSession;
    }

    const permissionResponse = await requireTenantPermissions(tenantSession, [
      'doctor-schedule:read',
    ]);

    if (permissionResponse) {
      return permissionResponse;
    }

    const { searchParams } = request.nextUrl;
    const page = parsePositiveInteger(searchParams.get('page'), 1);
    const limit = Math.min(999, parsePositiveInteger(searchParams.get('limit'), 10));
    const result = await getDoctorCustomSchedulesQuery({
      page,
      limit,
      tenantId: tenantSession.tenantId,
      toDate: searchParams.get('toDate') ?? undefined,
      doctorId: searchParams.get('doctorId') ?? undefined,
      fromDate: searchParams.get('fromDate') ?? undefined,
    });

    if (!result.success) {
      return NextResponse.json(
        { message: 'Validation failed', errors: result.errors },
        { status: result.status ?? StatusCodes.BAD_REQUEST }
      );
    }

    const { data, total } = result;

    return NextResponse.json<ListDoctorCustomSchedulesResponse>({
      data,
      meta: { total, pageSize: limit, pageNumber: page, totalPages: Math.ceil(total / limit) },
    });
  } catch {
    return NextResponse.json(
      { message: 'Internal Server Error' },
      { status: StatusCodes.INTERNAL_SERVER_ERROR }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const tenantSession = await requireTenantSession();

    if (tenantSession instanceof Response) {
      return tenantSession;
    }

    const permissionResponse = await requireTenantPermissions(tenantSession, [
      'doctor-schedule:create',
    ]);

    if (permissionResponse) {
      return permissionResponse;
    }

    let payload: unknown;

    try {
      payload = await request.json();
    } catch {
      return NextResponse.json(
        { message: 'Request body must be valid JSON' },
        { status: StatusCodes.BAD_REQUEST }
      );
    }

    const result = await createDoctorCustomScheduleCommand(payload, tenantSession.tenantId);

    if (!result.success) {
      return NextResponse.json(
        { message: 'Validation failed', errors: result.errors },
        { status: result.status ?? StatusCodes.BAD_REQUEST }
      );
    }

    recordServerEvent(
      analyticsActorFromSession(tenantSession, request),
      'schedule_changed',
      customScheduleChangedProperties('created', result.data)
    );

    return NextResponse.json<SaveDoctorCustomScheduleResponse>(
      { data: result.data },
      { status: StatusCodes.CREATED }
    );
  } catch {
    return NextResponse.json(
      { message: 'Internal Server Error' },
      { status: StatusCodes.INTERNAL_SERVER_ERROR }
    );
  }
}
