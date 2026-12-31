import { StatusCodes } from 'http-status-codes';
import { type NextRequest, NextResponse } from 'next/server';
import type { ImportChargeItemsResponse } from './types';

import { importChargeItemsCommand } from '@/app/api/lib/modules/charge-item/commands/import-charge-items-command';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';

export async function POST(request: NextRequest) {
  try {
    const tenantSession = await requireTenantSession();

    if (tenantSession instanceof Response) {
      return tenantSession;
    }

    const forbidden = await requireTenantPermissions(tenantSession, ['charge-item:create']);

    if (forbidden) {
      return forbidden;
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

    const result = await importChargeItemsCommand(payload, tenantSession.tenantId);

    if (!result.success) {
      const status = result.status ?? StatusCodes.BAD_REQUEST;

      return NextResponse.json(
        {
          message: status === StatusCodes.CONFLICT ? result.errors[0] : 'Validation failed',
          errors: result.errors,
        },
        { status }
      );
    }

    return NextResponse.json<ImportChargeItemsResponse>(
      { data: result.data },
      { status: result.data.dryRun ? StatusCodes.OK : StatusCodes.CREATED }
    );
  } catch {
    return NextResponse.json(
      { message: 'Internal Server Error' },
      { status: StatusCodes.INTERNAL_SERVER_ERROR }
    );
  }
}
