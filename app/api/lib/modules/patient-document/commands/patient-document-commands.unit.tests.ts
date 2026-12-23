import { StatusCodes } from 'http-status-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { deletePatientDocumentBlob } from '@/app/api/lib/storage/patient-document-storage';
import { patientDocumentRepository } from '../repository/patient-document-repository';
import type { PatientDocument } from '../schemas/patient-document-schema';
import { validateAddPatientDocument } from '../validator/add-patient-document-validator';
import { validateDeletePatientDocument } from '../validator/delete-patient-document-validator';
import { addPatientDocumentCommand } from './add-patient-document-command';
import { deletePatientDocumentCommand } from './delete-patient-document-command';

vi.mock('../repository/patient-document-repository', () => ({
  patientDocumentRepository: {
    addDocument: vi.fn(),
    isFileInUse: vi.fn(),
    deleteDocument: vi.fn(),
  },
}));
vi.mock('../validator/add-patient-document-validator', () => ({
  validateAddPatientDocument: vi.fn(),
}));
vi.mock('../validator/delete-patient-document-validator', () => ({
  validateDeletePatientDocument: vi.fn(),
}));
vi.mock('@/app/api/lib/storage/patient-document-storage', () => ({
  deletePatientDocumentBlob: vi.fn(),
}));

const repo = vi.mocked(patientDocumentRepository);
const validateAdd = vi.mocked(validateAddPatientDocument);
const validateDelete = vi.mocked(validateDeletePatientDocument);
const deleteBlob = vi.mocked(deletePatientDocumentBlob);

const metadata = {
  fileName: 'passport.pdf',
  fileUrl: 'https://abc.public.blob.vercel-storage.com/passport.pdf',
  contentType: 'application/pdf',
  fileSize: 2048,
};
const document: PatientDocument = { id: 4, patientId: 7, ...metadata, createdOn: new Date() };
const failure = {
  success: false as const,
  errors: ['Patient not found'],
  status: StatusCodes.NOT_FOUND,
};

describe('Patient Document commands', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    validateAdd.mockResolvedValue({
      success: true,
      data: { tenantId: 'tenant-1', patientId: 7, ...metadata },
    });
    validateDelete.mockResolvedValue({
      success: true,
      data: { tenantId: 'tenant-1', patientId: 7, documentId: 4 },
    });
    repo.addDocument.mockResolvedValue(document);
    repo.isFileInUse.mockResolvedValue(false);
    repo.deleteDocument.mockResolvedValue(document);
  });

  describe('addPatientDocumentCommand', () => {
    it('should not write when validation fails', async () => {
      validateAdd.mockResolvedValue(failure);

      await expect(addPatientDocumentCommand(7, 'tenant-1', metadata)).resolves.toEqual(failure);
      expect(repo.addDocument).not.toHaveBeenCalled();
    });

    it('should persist the validated data and return the created document', async () => {
      await expect(addPatientDocumentCommand(7, 'tenant-1', metadata)).resolves.toEqual({
        success: true,
        data: document,
      });
      expect(repo.addDocument).toHaveBeenCalledWith({
        tenantId: 'tenant-1',
        patientId: 7,
        ...metadata,
      });
    });
  });

  describe('deletePatientDocumentCommand', () => {
    it('should not delete when validation fails', async () => {
      validateDelete.mockResolvedValue(failure);

      await expect(deletePatientDocumentCommand(7, 4, 'tenant-1')).resolves.toEqual(failure);
      expect(repo.deleteDocument).not.toHaveBeenCalled();
      expect(deleteBlob).not.toHaveBeenCalled();
    });

    it('should keep the file when the row disappeared before the delete', async () => {
      repo.deleteDocument.mockResolvedValue(undefined);

      await expect(deletePatientDocumentCommand(7, 4, 'tenant-1')).resolves.toEqual({
        success: false,
        errors: ['Document not found'],
        status: StatusCodes.NOT_FOUND,
      });
      expect(deleteBlob).not.toHaveBeenCalled();
    });

    it('should remove the underlying file and return the deleted document', async () => {
      await expect(deletePatientDocumentCommand(7, 4, 'tenant-1')).resolves.toEqual({
        success: true,
        data: document,
      });
      expect(repo.deleteDocument).toHaveBeenCalledWith(4, 'tenant-1');
      expect(deleteBlob).toHaveBeenCalledWith(document.fileUrl);
    });

    it('should keep the file while another document uses it', async () => {
      repo.isFileInUse.mockResolvedValue(true);

      await expect(deletePatientDocumentCommand(7, 4, 'tenant-1')).resolves.toEqual({
        success: true,
        data: document,
      });
      expect(repo.isFileInUse).toHaveBeenCalledWith(document.fileUrl, 'tenant-1');
      expect(deleteBlob).not.toHaveBeenCalled();
    });
  });
});
