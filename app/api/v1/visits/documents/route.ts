import { StatusCodes } from 'http-status-codes';
import { type NextRequest, NextResponse } from 'next/server';
import type { UploadVisitDocumentResponse } from './types';

import { readDocumentUpload } from '@/app/api/lib/storage/read-document-upload';
import { uploadVisitDocument } from '@/app/api/lib/storage/visit-document-storage';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';

// Uploads a single file to Blob and returns its URL and metadata. Persisting the
// document against a Visit is a separate step (check-in payload or POST
// /visits/{id}/documents), so this route touches no database.
export async function POST(request: NextRequest) {
  try {
    const tenantSession = await requireTenantSession();

    if (tenantSession instanceof Response) {
      return tenantSession;
    }

    const permissionResponse = await requireTenantPermissions(tenantSession, [
      'visit-document:upload',
    ]);

    if (permissionResponse) {
      return permissionResponse;
    }

    const file = await readDocumentUpload(request);

    if (file instanceof Response) {
      return file;
    }

    const uploaded = await uploadVisitDocument(tenantSession.tenantId, file);

    return NextResponse.json<UploadVisitDocumentResponse>(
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
