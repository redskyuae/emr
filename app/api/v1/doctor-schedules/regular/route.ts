import { StatusCodes } from 'http-status-codes';
import { type NextRequest, NextResponse } from 'next/server';
import type { SaveRegularDoctorScheduleResponse } from './types';

import { scheduleChangedProperties } from '@/app/api/lib/analytics/access-schedule-event';
import {
  analyticsActorFromSession,
  recordServerEvent,
} from '@/app/api/lib/analytics/server-analytics';
import { saveRegularDoctorScheduleCommand } from '@/app/api/lib/modules/doctor-schedule/commands/save-regular-doctor-schedule-command';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';

export async function PUT(request: NextRequest) {
  try {
    const tenantSession = await requireTenantSession();

    if (tenantSession instanceof Response) {
      return tenantSession;
    }

    // Saving starts a new DoctorSchedule and ends the ones it replaces.
    const permissionResponse = await requireTenantPermissions(tenantSession, [
      'doctor-schedule:create',
      'doctor-schedule:update',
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

    const result = await saveRegularDoctorScheduleCommand(payload, tenantSession.tenantId);

    if (!result.success) {
      return NextResponse.json(
        { message: 'Validation failed', errors: result.errors },
        { status: result.status ?? StatusCodes.BAD_REQUEST }
      );
    }

    recordServerEvent(
      analyticsActorFromSession(tenantSession, request),
      'schedule_changed',
      scheduleChangedProperties('doctor', 'updated', result.data)
    );

    return NextResponse.json<SaveRegularDoctorScheduleResponse>({ data: result.data });
  } catch {
    return NextResponse.json(
      { message: 'Internal Server Error' },
      { status: StatusCodes.INTERNAL_SERVER_ERROR }
    );
  }
}
