import { StatusCodes } from 'http-status-codes';
import { NextResponse } from 'next/server';
import type { GetSourceSyncStatusResponse } from './types';

import { getSourceSyncStatusQuery } from '@/app/api/lib/modules/source-sync/queries/get-source-sync-status-query';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';

/** How the last Source Sync delivery went, shown beside the Appointments it brings Patients for. */
export async function GET() {
  try {
    const session = await requireTenantSession();
    if (session instanceof Response) return session;

    const denied = await requireTenantPermissions(session, ['appointment:read']);
    if (denied) return denied;

    const result = await getSourceSyncStatusQuery(session.tenantId);

    if (!result.success) {
      return NextResponse.json(
        { message: 'Validation failed', errors: result.errors },
        { status: result.status ?? StatusCodes.BAD_REQUEST }
      );
    }

    return NextResponse.json<GetSourceSyncStatusResponse>({ data: result.data });
  } catch {
    return NextResponse.json(
      { message: 'Internal Server Error' },
      { status: StatusCodes.INTERNAL_SERVER_ERROR }
    );
  }
}
