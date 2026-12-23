import { StatusCodes } from 'http-status-codes';
import { type NextRequest, NextResponse } from 'next/server';
import type { AddPatientDocumentResponse, ListPatientDocumentsResponse } from './types';

import { recordAuditEvent } from '@/app/api/lib/audit/audit-recorder';
import { addPatientDocumentCommand } from '@/app/api/lib/modules/patient-document/commands/add-patient-document-command';
import { listPatientDocumentsQuery } from '@/app/api/lib/modules/patient-document/queries/list-patient-documents-query';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';

type PatientDocumentsRouteContext = {
  params: Promise<{ id: string }>;
};

function errorResponse(errors: string[], status: number = StatusCodes.BAD_REQUEST) {
  const message = status === StatusCodes.NOT_FOUND ? errors[0] : 'Validation failed';

  return NextResponse.json({ message, errors }, { status });
}

export async function GET(_request: NextRequest, context: PatientDocumentsRouteContext) {
  try {
    const tenantSession = await requireTenantSession();

    if (tenantSession instanceof Response) {
      return tenantSession;
    }

    const permissionResponse = await requireTenantPermissions(tenantSession, ['patient:read']);

    if (permissionResponse) {
      return permissionResponse;
    }

    const { id } = await context.params;
    const result = await listPatientDocumentsQuery(id, tenantSession.tenantId);

    if (!result.success) {
      return errorResponse(result.errors, result.status);
    }

    return NextResponse.json<ListPatientDocumentsResponse>({ data: result.data });
  } catch {
    return NextResponse.json(
      { message: 'Internal Server Error' },
      { status: StatusCodes.INTERNAL_SERVER_ERROR }
    );
  }
}

export async function POST(request: NextRequest, context: PatientDocumentsRouteContext) {
  try {
    const tenantSession = await requireTenantSession();

    if (tenantSession instanceof Response) {
      return tenantSession;
    }

    const permissionResponse = await requireTenantPermissions(tenantSession, ['patient:update']);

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

    const result = await addPatientDocumentCommand(id, tenantSession.tenantId, payload);

    if (!result.success) {
      return errorResponse(result.errors, result.status);
    }

    // The file name is recorded, never its contents or URL.
    await recordAuditEvent(tenantSession, request, 'patient-document.add', {
      entityId: result.data.id,
      patientId: result.data.patientId,
      entityLabel: result.data.fileName,
      metadata: { contentType: result.data.contentType, fileSize: result.data.fileSize },
    });

    return NextResponse.json<AddPatientDocumentResponse>(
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
