import { beforeEach, describe, expect, it, vi } from 'vitest';

import { patientDocumentRepository } from '../repository/patient-document-repository';
import { validateListPatientDocuments } from '../validator/list-patient-documents-validator';
import { listPatientDocumentsQuery } from './list-patient-documents-query';

vi.mock('../repository/patient-document-repository', () => ({
  patientDocumentRepository: { listByPatient: vi.fn() },
}));
vi.mock('../validator/list-patient-documents-validator', () => ({
  validateListPatientDocuments: vi.fn(),
}));

const repo = vi.mocked(patientDocumentRepository);
const validateList = vi.mocked(validateListPatientDocuments);

describe('listPatientDocumentsQuery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    validateList.mockResolvedValue({ success: true, data: { tenantId: 'tenant-1', patientId: 7 } });
    repo.listByPatient.mockResolvedValue([{ id: 4 }] as never);
  });

  it('should not read documents when validation fails', async () => {
    const failure = { success: false as const, errors: ['Patient not found'], status: 404 };
    validateList.mockResolvedValue(failure);

    await expect(listPatientDocumentsQuery(7, 'tenant-1')).resolves.toEqual(failure);
    expect(repo.listByPatient).not.toHaveBeenCalled();
  });

  it('should return the documents of the Patient', async () => {
    await expect(listPatientDocumentsQuery(7, 'tenant-1')).resolves.toEqual({
      success: true,
      data: [{ id: 4 }],
      total: 1,
    });
    expect(repo.listByPatient).toHaveBeenCalledWith('tenant-1', 7);
  });
});
