import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { recordLifecycleEvent } from '@/app/api/lib/analytics/lifecycle-event-recorder';
import { recordAuditEvent } from '@/app/api/lib/audit/audit-recorder';
import { listPatientDocumentsQuery } from '@/app/api/lib/modules/patient-document/queries/list-patient-documents-query';
import { createPatientCommand } from '@/app/api/lib/modules/patient/commands/create-patient-command';
import { getPatientsQuery } from '@/app/api/lib/modules/patient/queries/get-patients-query';
import { requireTenantSession } from '@/app/api/lib/utils/auth-helpers';
import { GET, POST } from './route';

vi.mock('@/app/api/lib/analytics/lifecycle-event-recorder', () => ({
  recordLifecycleEvent: vi.fn(),
}));
vi.mock('@/app/api/lib/audit/audit-recorder', () => ({ recordAuditEvent: vi.fn() }));
vi.mock('@/app/api/lib/modules/patient/commands/create-patient-command', () => ({
  createPatientCommand: vi.fn(),
}));

vi.mock('@/app/api/lib/modules/patient-document/queries/list-patient-documents-query', () => ({
  listPatientDocumentsQuery: vi.fn(),
}));
vi.mock('@/app/api/lib/modules/patient/queries/get-patients-query', () => ({
  getPatientsQuery: vi.fn(),
}));
vi.mock('@/app/api/lib/utils/auth-helpers', () => ({
  requireTenantSession: vi.fn(),
}));

const getPatients = vi.mocked(getPatientsQuery);
const listDocuments = vi.mocked(listPatientDocumentsQuery);
const createPatient = vi.mocked(createPatientCommand);
const recordEvent = vi.mocked(recordLifecycleEvent);
const recordAudit = vi.mocked(recordAuditEvent);
const requireSession = vi.mocked(requireTenantSession);

describe('Patients route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireSession.mockResolvedValue({
      tenantId: 'tenant-1',
      session: { user: { id: 'admin-1' } },
    } as never);
    getPatients.mockResolvedValue({ success: true, data: [], total: 0 });
  });

  it('should parse the Patient registration status filter', async () => {
    const request = new NextRequest(
      'http://localhost/api/v1/patients?registrationStatus=registered'
    );

    await GET(request);

    expect(getPatients).toHaveBeenCalledWith(
      expect.objectContaining({ registrationStatus: 'registered' })
    );
  });

  it('should ignore an invalid Patient registration status filter', async () => {
    const request = new NextRequest('http://localhost/api/v1/patients?registrationStatus=unknown');

    await GET(request);

    expect(getPatients).toHaveBeenCalledWith(
      expect.objectContaining({ registrationStatus: undefined })
    );
  });
});

describe('Register Patient route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireSession.mockResolvedValue({
      tenantId: 'tenant-1',
      session: { user: { id: 'admin-1' } },
    } as never);
  });

  function postRequest(body: object = { firstName: 'Aisha' }) {
    return new NextRequest('http://localhost/api/v1/patients', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  const provisional = {
    success: true,
    data: { id: 9, mrn: 'MRN-0009', registrationStatus: 'provisional' } as never,
  } as const;
  const document = {
    id: 31,
    patientId: 9,
    fileSize: 2048,
    fileName: 'passport.pdf',
    contentType: 'application/pdf',
    fileUrl: 'https://abc.public.blob.vercel-storage.com/passport.pdf',
    createdOn: new Date(),
  };

  it('should record a direct patient_registered for a created Registered Patient', async () => {
    createPatient.mockResolvedValue({
      success: true,
      data: {
        id: 9,
        registrationStatus: 'registered',
        emiratesId: null,
        isMedicalTourist: true,
        identityDocuments: [{ id: 1 }],
      } as never,
    });

    const response = await POST(postRequest());

    expect(response.status).toBe(201);
    expect(recordEvent).toHaveBeenCalledTimes(1);
    const [, , event, buildProperties] = recordEvent.mock.calls[0];
    expect(event).toBe('patient_registered');
    expect(buildProperties()).toEqual({
      registration_path: 'direct',
      has_emirates_id: false,
      is_medical_tourist: true,
      identity_document_count: 1,
    });
  });

  it('should record a patient.create Audit Event for the created Patient', async () => {
    createPatient.mockResolvedValue({
      success: true,
      data: { id: 9, mrn: 'MRN-0009', registrationStatus: 'provisional' } as never,
    });

    await POST(postRequest());

    expect(recordAudit).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      'patient.create',
      expect.objectContaining({ entityId: 9, patientId: 9, entityLabel: 'MRN-0009' })
    );
  });

  it('should record each document saved with the Patient, without its URL', async () => {
    createPatient.mockResolvedValue(provisional);
    listDocuments.mockResolvedValue({
      success: true,
      data: [document, { ...document, id: 32, fileName: 'insurance.pdf' }],
      total: 2,
    });

    await POST(postRequest({ firstName: 'Aisha', documents: [{}, {}] }));

    expect(listDocuments).toHaveBeenCalledWith(9, 'tenant-1');
    const added = recordAudit.mock.calls.filter(
      ([, , action]) => action === 'patient-document.add'
    );
    expect(added.map(([, , , details]) => details)).toEqual([
      {
        entityId: 31,
        patientId: 9,
        entityLabel: 'passport.pdf',
        metadata: { contentType: 'application/pdf', fileSize: 2048 },
      },
      expect.objectContaining({ entityId: 32, entityLabel: 'insurance.pdf' }),
    ]);
  });

  it('should still register the Patient when the documents cannot be read for the Audit Log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    createPatient.mockResolvedValue(provisional);
    listDocuments.mockRejectedValue(new Error('connection lost'));

    const response = await POST(postRequest({ firstName: 'Aisha', documents: [{}] }));

    expect(response.status).toBe(201);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it('should not look for documents when none were sent', async () => {
    createPatient.mockResolvedValue(provisional);

    await POST(postRequest());

    expect(listDocuments).not.toHaveBeenCalled();
  });

  it('should record nothing when registration is rejected', async () => {
    createPatient.mockResolvedValue({ success: false, errors: ['First name is required'] });

    const response = await POST(postRequest());

    expect(response.status).toBe(400);
    expect(recordEvent).not.toHaveBeenCalled();
    expect(recordAudit).not.toHaveBeenCalled();
  });
});
