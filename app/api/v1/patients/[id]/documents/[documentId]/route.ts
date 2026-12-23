import { StatusCodes } from 'http-status-codes';
import { type NextRequest, NextResponse } from 'next/server';

import { recordAuditEvent } from '@/app/api/lib/audit/audit-recorder';
import { deletePatientDocumentCommand } from '@/app/api/lib/modules/patient-document/commands/delete-patient-document-command';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';

type PatientDocumentRouteContext = {
  params: Promise<{ id: string; documentId: string }>;
};

export async function DELETE(request: NextRequest, context: PatientDocumentRouteContext) {
  try {
    const tenantSession = await requireTenantSession();

    if (tenantSession instanceof Response) {
      return tenantSession;
    }

    const permissionResponse = await requireTenantPermissions(tenantSession, ['patient:update']);

    if (permissionResponse) {
      return permissionResponse;
    }

    const { id, documentId } = await context.params;
    const result = await deletePatientDocumentCommand(id, documentId, tenantSession.tenantId);

    if (!result.success) {
      const status = result.status ?? StatusCodes.BAD_REQUEST;
      const message = status === StatusCodes.NOT_FOUND ? result.errors[0] : 'Validation failed';

      return NextResponse.json({ message, errors: result.errors }, { status });
    }

    // The file name is recorded, never its contents or URL.
    await recordAuditEvent(tenantSession, request, 'patient-document.delete', {
      entityId: result.data.id,
      patientId: result.data.patientId,
      entityLabel: result.data.fileName,
      metadata: { contentType: result.data.contentType, fileSize: result.data.fileSize },
    });

    return new Response(null, { status: StatusCodes.NO_CONTENT });
  } catch {
    return NextResponse.json(
      { message: 'Internal Server Error' },
      { status: StatusCodes.INTERNAL_SERVER_ERROR }
    );
  }
}
