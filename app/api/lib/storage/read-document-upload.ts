import { StatusCodes } from 'http-status-codes';
import { type NextRequest, NextResponse } from 'next/server';

import {
  ACCEPTED_VISIT_DOCUMENT_TYPES,
  MAX_VISIT_DOCUMENT_BYTES,
} from '@/app/api/lib/modules/visit-document/schemas/visit-document-schema';

const ACCEPTED_TYPES = new Set<string>(ACCEPTED_VISIT_DOCUMENT_TYPES);

function badRequest(message: string) {
  return NextResponse.json({ message }, { status: StatusCodes.BAD_REQUEST });
}

/**
 * Reads the `file` field of a multipart document upload, or returns the response that refuses it.
 * Visit and Patient documents share one size limit and one list of accepted types.
 */
export async function readDocumentUpload(request: NextRequest): Promise<File | NextResponse> {
  let formData: FormData;

  try {
    formData = await request.formData();
  } catch {
    return badRequest('Request must be multipart/form-data with a file field');
  }

  const file = formData.get('file');

  if (!(file instanceof File) || file.size === 0) {
    return badRequest('A non-empty file is required');
  }

  if (file.size > MAX_VISIT_DOCUMENT_BYTES) {
    return badRequest('File must be at most 4.5MB');
  }

  if (!ACCEPTED_TYPES.has(file.type)) {
    return badRequest('File must be a PDF or an image (PNG, JPEG, WEBP, GIF, TIFF)');
  }

  // Without a Blob token @vercel/blob throws an opaque error; surface the real
  // cause so the operator knows the store still needs configuring.
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return NextResponse.json(
      { message: 'Document storage is not configured. Set BLOB_READ_WRITE_TOKEN.' },
      { status: StatusCodes.SERVICE_UNAVAILABLE }
    );
  }

  return file;
}
