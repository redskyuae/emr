import { StatusCodes } from 'http-status-codes';
import { type NextRequest, NextResponse } from 'next/server';
import type { UploadPatientDocumentResponse } from './types';

import { uploadPatientDocument } from '@/app/api/lib/storage/patient-document-storage';
import { readDocumentUpload } from '@/app/api/lib/storage/read-document-upload';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';

// Uploads a single file to Blob and returns its URL and metadata. Persisting the document
// against a Patient is a separate step (registration payload or POST
// /patients/{id}/documents), so this route touches no database.
export async function POST(request: NextRequest) {
  try {
    const tenantSession = await requireTenantSession();

    if (tenantSession instanceof Response) {
      return tenantSession;
    }

    // Registering a Patient and editing one both attach documents, so either Permission will do.
    const createDenied = await requireTenantPermissions(tenantSession, ['patient:create']);
    const denied =
      createDenied && (await requireTenantPermissions(tenantSession, ['patient:update']));

    if (denied) {
      return denied;
    }

    const file = await readDocumentUpload(request);

    if (file instanceof Response) {
      return file;
    }

    const uploaded = await uploadPatientDocument(tenantSession.tenantId, file);

    return NextResponse.json<UploadPatientDocumentResponse>(
      { data: uploaded },
      { status: StatusCodes.CREATED }
    );
  } catch {
    return NextResponse.json(
      { message: 'Internal Server Error' },
      { status: StatusCodes.INTERNAL_SERVER_ERROR }
    );
  }
}
