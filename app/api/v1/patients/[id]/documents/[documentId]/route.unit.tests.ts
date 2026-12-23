import { StatusCodes } from 'http-status-codes';
import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { recordAuditEvent } from '@/app/api/lib/audit/audit-recorder';
import { deletePatientDocumentCommand } from '@/app/api/lib/modules/patient-document/commands/delete-patient-document-command';
import { requireTenantPermissions, requireTenantSession } from '@/app/api/lib/utils/auth-helpers';
import { DELETE } from './route';

vi.mock('@/app/api/lib/audit/audit-recorder', () => ({ recordAuditEvent: vi.fn() }));
vi.mock('@/app/api/lib/modules/patient-document/commands/delete-patient-document-command', () => ({
  deletePatientDocumentCommand: vi.fn(),
}));
vi.mock('@/app/api/lib/utils/auth-helpers', () => ({
  requireTenantPermissions: vi.fn(),
  requireTenantSession: vi.fn(),
}));

const deleteDocument = vi.mocked(deletePatientDocumentCommand);
const requirePermissions = vi.mocked(requireTenantPermissions);
const requireSession = vi.mocked(requireTenantSession);
const recordAudit = vi.mocked(recordAuditEvent);

const tenantSession = { tenantId: 'tenant-1', session: { user: { id: 'user-1' } } };
const context = { params: Promise.resolve({ id: '7', documentId: '5' }) };
const document = {
  id: 5,
  patientId: 7,
  fileName: 'passport.pdf',
  contentType: 'application/pdf',
  fileSize: 20480,
};
const request = () =>
  new NextRequest('http://localhost/api/v1/patients/7/documents/5', { method: 'DELETE' });

describe('Delete Patient Document route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireSession.mockResolvedValue(tenantSession as never);
    requirePermissions.mockResolvedValue(null);
    deleteDocument.mockResolvedValue({ success: true, data: document } as never);
  });

  it('should return forbidden without deleting when patient:update is absent', async () => {
    requirePermissions.mockResolvedValue(
      NextResponse.json({ message: 'Forbidden' }, { status: StatusCodes.FORBIDDEN })
    );

    expect((await DELETE(request(), context)).status).toBe(StatusCodes.FORBIDDEN);
    expect(requirePermissions).toHaveBeenCalledWith(tenantSession, ['patient:update']);
    expect(deleteDocument).not.toHaveBeenCalled();
  });

  it('should delete the document and record who deleted it', async () => {
    const response = await DELETE(request(), context);

    expect(response.status).toBe(StatusCodes.NO_CONTENT);
    expect(deleteDocument).toHaveBeenCalledWith('7', '5', 'tenant-1');
    expect(recordAudit).toHaveBeenCalledWith(
      tenantSession,
      expect.anything(),
      'patient-document.delete',
      expect.objectContaining({ entityId: 5, patientId: 7, entityLabel: 'passport.pdf' })
    );
  });

  it('should answer 404 when the document is missing', async () => {
    const errors = ['Document not found'];
    deleteDocument.mockResolvedValue({ success: false, errors, status: StatusCodes.NOT_FOUND });

    const response = await DELETE(request(), context);

    expect(response.status).toBe(StatusCodes.NOT_FOUND);
    await expect(response.json()).resolves.toEqual({ message: 'Document not found', errors });
    expect(recordAudit).not.toHaveBeenCalled();
  });
});
