import { StatusCodes } from 'http-status-codes';
import { type NextRequest, NextResponse } from 'next/server';

import { resolveAppointmentDoctorScope } from '@/app/api/lib/modules/appointment/appointment-doctor-scope';
import { deleteAppointmentCommand } from '@/app/api/lib/modules/appointment/commands/delete-appointment-command';
import { updateAppointmentCommand } from '@/app/api/lib/modules/appointment/commands/update-appointment-command';
import { getAppointmentByIdQuery } from '@/app/api/lib/modules/appointment/queries/get-appointment-by-id-query';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';
import type {
  DeleteAppointmentResponse,
  GetAppointmentResponse,
  UpdateAppointmentResponse,
} from './types';

type AppointmentRouteContext = {
  params: Promise<{ id: string }>;
};

/** The first error says what went wrong, except for a malformed request. */
function errorMessage(status: number, errors: string[]) {
  if (status === StatusCodes.NOT_FOUND) return 'Appointment not found';
  return status === StatusCodes.BAD_REQUEST ? 'Validation failed' : errors[0];
}

export async function GET(_request: NextRequest, context: AppointmentRouteContext) {
  try {
    const tenantSession = await requireTenantSession();

    if (tenantSession instanceof Response) {
      return tenantSession;
    }

    const { id } = await context.params;
    const doctorScope = await resolveAppointmentDoctorScope(
      tenantSession.session.user.id,
      tenantSession.tenantId
    );
    const result = await getAppointmentByIdQuery(id, tenantSession.tenantId, doctorScope);

    if (!result.success) {
      const status = result.status ?? StatusCodes.BAD_REQUEST;
      const message =
        status === StatusCodes.NOT_FOUND ? 'Appointment not found' : 'Validation failed';

      return NextResponse.json({ message, errors: result.errors }, { status });
    }

    return NextResponse.json<GetAppointmentResponse>({ data: result.data });
  } catch {
    return NextResponse.json(
      { message: 'Internal Server Error' },
      { status: StatusCodes.INTERNAL_SERVER_ERROR }
    );
  }
}

export async function PATCH(request: NextRequest, context: AppointmentRouteContext) {
  try {
    const tenantSession = await requireTenantSession();
    if (tenantSession instanceof Response) return tenantSession;

    const denied = await requireTenantPermissions(tenantSession, ['appointment:update']);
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

    // Therapist Reassignment has its own Permission, needed only when the Therapist changes.
    const reassignmentDenied = await requireTenantPermissions(tenantSession, [
      'appointment:reassign-therapist',
    ]);
    const result = await updateAppointmentCommand(
      id,
      payload,
      { userId: tenantSession.session.user.id, canReassignTherapist: !reassignmentDenied },
      tenantSession.tenantId
    );

    if (!result.success) {
      const status = result.status ?? StatusCodes.BAD_REQUEST;
      return NextResponse.json(
        { message: errorMessage(status, result.errors), errors: result.errors },
        { status }
      );
    }

    return NextResponse.json<UpdateAppointmentResponse>({ data: result.data });
  } catch {
    return NextResponse.json(
      { message: 'Internal Server Error' },
      { status: StatusCodes.INTERNAL_SERVER_ERROR }
    );
  }
}

export async function DELETE(_request: NextRequest, context: AppointmentRouteContext) {
  try {
    const tenantSession = await requireTenantSession();
    if (tenantSession instanceof Response) return tenantSession;

    const denied = await requireTenantPermissions(tenantSession, ['appointment:delete']);
    if (denied) return denied;

    const { id } = await context.params;
    const result = await deleteAppointmentCommand(
      id,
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

    return new NextResponse<DeleteAppointmentResponse>(null, { status: StatusCodes.NO_CONTENT });
  } catch {
    return NextResponse.json(
      { message: 'Internal Server Error' },
      { status: StatusCodes.INTERNAL_SERVER_ERROR }
    );
  }
}
