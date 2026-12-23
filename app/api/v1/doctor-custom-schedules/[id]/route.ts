import { StatusCodes } from 'http-status-codes';
import { type NextRequest, NextResponse } from 'next/server';
import type { GetDoctorCustomScheduleResponse, UpdateDoctorCustomScheduleResponse } from './types';

import { customScheduleChangedProperties } from '@/app/api/lib/analytics/access-schedule-event';
import {
  analyticsActorFromSession,
  recordServerEvent,
} from '@/app/api/lib/analytics/server-analytics';
import { deleteDoctorCustomScheduleCommand } from '@/app/api/lib/modules/doctor-custom-schedule/commands/delete-doctor-custom-schedule-command';
import { updateDoctorCustomScheduleCommand } from '@/app/api/lib/modules/doctor-custom-schedule/commands/update-doctor-custom-schedule-command';
import { getDoctorCustomScheduleByIdQuery } from '@/app/api/lib/modules/doctor-custom-schedule/queries/get-doctor-custom-schedule-by-id-query';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';

type DoctorCustomScheduleRouteContext = {
  params: Promise<{ id: string }>;
};

function errorMessage(status: number, errors: string[]) {
  const isSpecific = status === StatusCodes.NOT_FOUND || status === StatusCodes.CONFLICT;
  return isSpecific && errors.length === 1 ? errors[0] : 'Validation failed';
}

export async function GET(_request: NextRequest, context: DoctorCustomScheduleRouteContext) {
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

    const { id } = await context.params;
    const result = await getDoctorCustomScheduleByIdQuery(id, tenantSession.tenantId);

    if (!result.success) {
      const status = result.status ?? StatusCodes.BAD_REQUEST;

      return NextResponse.json(
        { message: errorMessage(status, result.errors), errors: result.errors },
        { status }
      );
    }

    return NextResponse.json<GetDoctorCustomScheduleResponse>({ data: result.data });
  } catch {
    return NextResponse.json(
      { message: 'Internal Server Error' },
      { status: StatusCodes.INTERNAL_SERVER_ERROR }
    );
  }
}

export async function PUT(request: NextRequest, context: DoctorCustomScheduleRouteContext) {
  try {
    const tenantSession = await requireTenantSession();

    if (tenantSession instanceof Response) {
      return tenantSession;
    }

    const permissionResponse = await requireTenantPermissions(tenantSession, [
      'doctor-schedule:update',
    ]);

    if (permissionResponse) {
      return permissionResponse;
    }

    const { id } = await context.params;
    let payload: unknown;

    try {
      payload = await request.json();
    } catch {
      return NextResponse.json(
        { message: 'Request body must be valid JSON' },
        { status: StatusCodes.BAD_REQUEST }
      );
    }

    const result = await updateDoctorCustomScheduleCommand(id, payload, tenantSession.tenantId);

    if (!result.success) {
      const status = result.status ?? StatusCodes.BAD_REQUEST;

      return NextResponse.json(
        { message: errorMessage(status, result.errors), errors: result.errors },
        { status }
      );
    }

    recordServerEvent(
      analyticsActorFromSession(tenantSession, request),
      'schedule_changed',
      customScheduleChangedProperties('updated', result.data)
    );

    return NextResponse.json<UpdateDoctorCustomScheduleResponse>({ data: result.data });
  } catch {
    return NextResponse.json(
      { message: 'Internal Server Error' },
      { status: StatusCodes.INTERNAL_SERVER_ERROR }
    );
  }
}

export async function DELETE(request: NextRequest, context: DoctorCustomScheduleRouteContext) {
  try {
    const tenantSession = await requireTenantSession();

    if (tenantSession instanceof Response) {
      return tenantSession;
    }

    const permissionResponse = await requireTenantPermissions(tenantSession, [
      'doctor-schedule:update',
    ]);

    if (permissionResponse) {
      return permissionResponse;
    }

    const { id } = await context.params;
    const result = await deleteDoctorCustomScheduleCommand(id, tenantSession.tenantId);

    if (!result.success) {
      const status = result.status ?? StatusCodes.BAD_REQUEST;

      return NextResponse.json(
        { message: errorMessage(status, result.errors), errors: result.errors },
        { status }
      );
    }

    recordServerEvent(
      analyticsActorFromSession(tenantSession, request),
      'schedule_changed',
      customScheduleChangedProperties('deleted', result.data)
    );

    return new Response(null, { status: StatusCodes.NO_CONTENT });
  } catch {
    return NextResponse.json(
      { message: 'Internal Server Error' },
      { status: StatusCodes.INTERNAL_SERVER_ERROR }
    );
  }
}
