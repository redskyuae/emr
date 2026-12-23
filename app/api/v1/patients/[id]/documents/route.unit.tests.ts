import { StatusCodes } from 'http-status-codes';
import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { recordAuditEvent } from '@/app/api/lib/audit/audit-recorder';
import { addPatientDocumentCommand } from '@/app/api/lib/modules/patient-document/commands/add-patient-document-command';
import { listPatientDocumentsQuery } from '@/app/api/lib/modules/patient-document/queries/list-patient-documents-query';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';
import { GET, POST } from './route';

vi.mock('@/app/api/lib/audit/audit-recorder', () => ({ recordAuditEvent: vi.fn() }));
vi.mock('@/app/api/lib/modules/patient-document/commands/add-patient-document-command', () => ({
  addPatientDocumentCommand: vi.fn(),
}));
vi.mock('@/app/api/lib/modules/patient-document/queries/list-patient-documents-query', () => ({
  listPatientDocumentsQuery: vi.fn(),
}));
vi.mock('@/app/api/lib/utils/auth-helpers', () => ({
  requireTenantPermissions: vi.fn(),
  requireTenantSession: vi.fn(),
}));

const requirePermissions = vi.mocked(requireTenantPermissions);
const requireSession = vi.mocked(requireTenantSession);
const listDocuments = vi.mocked(listPatientDocumentsQuery);
const addDocument = vi.mocked(addPatientDocumentCommand);
const recordAudit = vi.mocked(recordAuditEvent);

const tenantSession = { tenantId: 'tenant-1', session: { user: { id: 'user-1' } } };
const context = { params: Promise.resolve({ id: '7' }) };
const document = {
  id: 5,
  patientId: 7,
  fileName: 'passport.pdf',
  contentType: 'application/pdf',
  fileSize: 20480,
};
const URL_PATH = 'http://localhost/api/v1/patients/7/documents';

const listRequest = () => new NextRequest(URL_PATH);
const addRequest = (body = JSON.stringify({ fileName: 'passport.pdf' })) =>
  new NextRequest(URL_PATH, { method: 'POST', body });
const denied = (status: number) => NextResponse.json({ message: 'Denied' }, { status });

describe('Patient Documents route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireSession.mockResolvedValue(tenantSession as never);
    requirePermissions.mockResolvedValue(null);
    listDocuments.mockResolvedValue({ success: true, data: [document], total: 1 } as never);
    addDocument.mockResolvedValue({ success: true, data: document } as never);
  });

  it('should return unauthorized without a Session', async () => {
    requireSession.mockResolvedValue(denied(StatusCodes.UNAUTHORIZED));

    expect((await GET(listRequest(), context)).status).toBe(StatusCodes.UNAUTHORIZED);
    expect((await POST(addRequest(), context)).status).toBe(StatusCodes.UNAUTHORIZED);
    expect(requirePermissions).not.toHaveBeenCalled();
  });

  it('should return forbidden without reading or writing', async () => {
    requirePermissions.mockResolvedValue(denied(StatusCodes.FORBIDDEN));

    expect((await GET(listRequest(), context)).status).toBe(StatusCodes.FORBIDDEN);
    expect((await POST(addRequest(), context)).status).toBe(StatusCodes.FORBIDDEN);
    expect(listDocuments).not.toHaveBeenCalled();
    expect(addDocument).not.toHaveBeenCalled();
  });

  it('should require patient:read and list the documents', async () => {
    const response = await GET(listRequest(), context);

    expect(response.status).toBe(StatusCodes.OK);
    await expect(response.json()).resolves.toEqual({ data: [document] });
    expect(requirePermissions).toHaveBeenCalledWith(tenantSession, ['patient:read']);
    expect(listDocuments).toHaveBeenCalledWith('7', 'tenant-1');
  });

  it('should answer 404 when the Patient is missing', async () => {
    const errors = ['Patient not found'];
    listDocuments.mockResolvedValue({ success: false, errors, status: StatusCodes.NOT_FOUND });

    const response = await GET(listRequest(), context);

    expect(response.status).toBe(StatusCodes.NOT_FOUND);
    await expect(response.json()).resolves.toEqual({ message: 'Patient not found', errors });
  });

  it('should require patient:update, add the document and record who added it', async () => {
    const response = await POST(addRequest(), context);

    expect(response.status).toBe(StatusCodes.CREATED);
    expect(requirePermissions).toHaveBeenCalledWith(tenantSession, ['patient:update']);
    expect(addDocument).toHaveBeenCalledWith('7', 'tenant-1', { fileName: 'passport.pdf' });
    expect(recordAudit).toHaveBeenCalledWith(
      tenantSession,
      expect.anything(),
      'patient-document.add',
      {
        entityId: 5,
        patientId: 7,
        entityLabel: 'passport.pdf',
        metadata: { contentType: 'application/pdf', fileSize: 20480 },
      }
    );
  });

  it('should reject invalid JSON', async () => {
    const response = await POST(addRequest('{'), context);

    expect(response.status).toBe(StatusCodes.BAD_REQUEST);
    expect(addDocument).not.toHaveBeenCalled();
  });

  it('should not record an Audit Event when the document is refused', async () => {
    const errors = ['File name is required'];
    addDocument.mockResolvedValue({ success: false, errors });

    const response = await POST(addRequest(), context);

    expect(response.status).toBe(StatusCodes.BAD_REQUEST);
    await expect(response.json()).resolves.toEqual({ message: 'Validation failed', errors });
    expect(recordAudit).not.toHaveBeenCalled();
  });
});
