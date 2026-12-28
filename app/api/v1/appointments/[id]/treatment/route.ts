import { StatusCodes } from 'http-status-codes';
import { type NextRequest, NextResponse } from 'next/server';

import { setAppointmentTreatmentCommand } from '@/app/api/lib/modules/appointment/commands/set-appointment-treatment-command';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';
import type { SetAppointmentTreatmentResponse } from './types';

type AppointmentRouteContext = {
  params: Promise<{ id: string }>;
};

/** The first error says what went wrong, except for a malformed request. */
function errorMessage(status: number, errors: string[]) {
  if (status === StatusCodes.NOT_FOUND) return 'Appointment not found';
  return status === StatusCodes.BAD_REQUEST ? 'Validation failed' : errors[0];
}

export async function PUT(request: NextRequest, context: AppointmentRouteContext) {
  try {
    const tenantSession = await requireTenantSession();
    if (tenantSession instanceof Response) return tenantSession;

    const denied = await requireTenantPermissions(tenantSession, [
      'appointment:read',
      'patient-treatment-plan:assign',
    ]);
    if (denied) return denied;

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

    const result = await setAppointmentTreatmentCommand(
      id,
      payload,
      tenantSession.session.user.id,
      tenantSession.tenantId
    );

    if (!result.success) {
      const status = result.status ?? StatusCodes.BAD_REQUEST;
      return NextResponse.json(
        { message: errorMessage(status, result.errors), errors: result.errors },
        { status }
      );
    }

    return NextResponse.json<SetAppointmentTreatmentResponse>({ data: result.data });
  } catch {
    return NextResponse.json(
      { message: 'Internal Server Error' },
      { status: StatusCodes.INTERNAL_SERVER_ERROR }
    );
  }
}
