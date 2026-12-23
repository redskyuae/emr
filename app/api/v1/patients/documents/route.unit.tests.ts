import { StatusCodes } from 'http-status-codes';
import { NextRequest, NextResponse } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { uploadPatientDocument } from '@/app/api/lib/storage/patient-document-storage';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';
import { POST } from './route';

vi.mock('@/app/api/lib/storage/patient-document-storage', () => ({
  uploadPatientDocument: vi.fn(),
}));
vi.mock('@/app/api/lib/utils/auth-helpers', () => ({
  requireTenantPermissions: vi.fn(),
  requireTenantSession: vi.fn(),
}));

const upload = vi.mocked(uploadPatientDocument);
const requirePermissions = vi.mocked(requireTenantPermissions);
const requireSession = vi.mocked(requireTenantSession);

const tenantSession = { tenantId: 'tenant-1', session: { user: { id: 'user-1' } } };
const uploaded = {
  fileName: 'passport.pdf',
  fileUrl: 'https://blob.example.com/passport.pdf',
  contentType: 'application/pdf',
  fileSize: 3,
};

function request(
  file: File | null = new File(['pdf'], 'passport.pdf', { type: 'application/pdf' })
) {
  const formData = new FormData();
  if (file) formData.set('file', file);

  return new NextRequest('http://localhost/api/v1/patients/documents', {
    method: 'POST',
    body: formData,
  });
}

function grant(...granted: string[]) {
  requirePermissions.mockImplementation(async (_session, keys) =>
    keys.every((key) => granted.includes(key))
      ? null
      : NextResponse.json({ message: 'Forbidden' }, { status: StatusCodes.FORBIDDEN })
  );
}

describe('Upload Patient Document route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('BLOB_READ_WRITE_TOKEN', 'test-blob-token');
    requireSession.mockResolvedValue(tenantSession as never);
    grant('patient:create');
    upload.mockResolvedValue(uploaded);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('should return unauthorized without checking permission', async () => {
    requireSession.mockResolvedValue(
      NextResponse.json({ message: 'Unauthorized' }, { status: StatusCodes.UNAUTHORIZED })
    );

    expect((await POST(request())).status).toBe(StatusCodes.UNAUTHORIZED);
    expect(requirePermissions).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
  });

  it('should return forbidden when the user may neither register nor update Patients', async () => {
    grant('patient:read');

    expect((await POST(request())).status).toBe(StatusCodes.FORBIDDEN);
    expect(upload).not.toHaveBeenCalled();
  });

  it.each(['patient:create', 'patient:update'])(
    'should upload the file for the active Tenant with %s',
    async (permission) => {
      grant(permission);

      const response = await POST(request());

      expect(response.status).toBe(StatusCodes.CREATED);
      await expect(response.json()).resolves.toEqual({ data: uploaded });
      expect(upload).toHaveBeenCalledWith('tenant-1', expect.any(File));
    }
  );

  it.each([
    ['a missing file', null, 'A non-empty file is required'],
    [
      'an unsupported type',
      new File(['text'], 'notes.txt', { type: 'text/plain' }),
      'File must be a PDF or an image (PNG, JPEG, WEBP, GIF, TIFF)',
    ],
    [
      'a file over the size limit',
      new File([new Uint8Array(4.5 * 1024 * 1024 + 1)], 'scan.png', { type: 'image/png' }),
      'File must be at most 4.5MB',
    ],
  ])('should reject %s', async (_label, file, message) => {
    const response = await POST(request(file));

    expect(response.status).toBe(StatusCodes.BAD_REQUEST);
    await expect(response.json()).resolves.toEqual({ message });
    expect(upload).not.toHaveBeenCalled();
  });

  it('should say when document storage is not configured', async () => {
    vi.stubEnv('BLOB_READ_WRITE_TOKEN', '');

    expect((await POST(request())).status).toBe(StatusCodes.SERVICE_UNAVAILABLE);
    expect(upload).not.toHaveBeenCalled();
  });
});
