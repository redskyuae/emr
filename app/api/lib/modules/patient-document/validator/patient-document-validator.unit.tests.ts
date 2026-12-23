import { StatusCodes } from 'http-status-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { patientRepository } from '../../patient/repository/patient-repository';
import { patientDocumentRepository } from '../repository/patient-document-repository';
import { validateAddPatientDocument } from './add-patient-document-validator';
import { validateDeletePatientDocument } from './delete-patient-document-validator';
import { validateListPatientDocuments } from './list-patient-documents-validator';

vi.mock('../../patient/repository/patient-repository', () => ({
  patientRepository: { getPatientById: vi.fn() },
}));
vi.mock('../repository/patient-document-repository', () => ({
  patientDocumentRepository: { findById: vi.fn() },
}));

const patientRepo = vi.mocked(patientRepository);
const documentRepo = vi.mocked(patientDocumentRepository);

const metadata = {
  fileName: 'passport.pdf',
  fileUrl:
    'https://abc123.public.blob.vercel-storage.com/tenants/tenant-1/patient-documents/passport-x1.pdf',
  contentType: 'application/pdf',
  fileSize: 2048,
};
const patientNotFound = {
  success: false,
  errors: ['Patient not found'],
  status: StatusCodes.NOT_FOUND,
};

describe('Patient Document validators', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    patientRepo.getPatientById.mockResolvedValue({ id: 7 } as never);
    documentRepo.findById.mockResolvedValue({ id: 4, patientId: 7 } as never);
  });

  describe('validateAddPatientDocument', () => {
    it('should reject invalid metadata without touching the repository', async () => {
      const result = await validateAddPatientDocument(7, 'tenant-1', { ...metadata, fileName: '' });

      expect(result).toEqual({ success: false, errors: ['File name is required'] });
      expect(patientRepo.getPatientById).not.toHaveBeenCalled();
    });

    it('should reject a file uploaded for another Tenant without touching the repository', async () => {
      const result = await validateAddPatientDocument(7, 'tenant-2', metadata);

      expect(result).toEqual({
        success: false,
        errors: ['Document passport.pdf was not uploaded for this Tenant.'],
      });
      expect(patientRepo.getPatientById).not.toHaveBeenCalled();
    });

    it('should reject an invalid Patient ID', async () => {
      await expect(validateAddPatientDocument('abc', 'tenant-1', metadata)).resolves.toEqual({
        success: false,
        errors: ['Patient abc is Invalid.'],
      });
    });

    it('should return not found when the Patient is missing', async () => {
      patientRepo.getPatientById.mockResolvedValue(undefined);

      await expect(validateAddPatientDocument(7, 'tenant-1', metadata)).resolves.toEqual(
        patientNotFound
      );
    });

    it('should return the validated data on success', async () => {
      await expect(validateAddPatientDocument('7', 'tenant-1', metadata)).resolves.toEqual({
        success: true,
        data: { ...metadata, tenantId: 'tenant-1', patientId: 7 },
      });
    });
  });

  describe('validateListPatientDocuments', () => {
    it('should return not found when the Patient is missing', async () => {
      patientRepo.getPatientById.mockResolvedValue(undefined);

      await expect(validateListPatientDocuments(7, 'tenant-1')).resolves.toEqual(patientNotFound);
    });

    it('should return the Tenant and Patient on success', async () => {
      await expect(validateListPatientDocuments('7', 'tenant-1')).resolves.toEqual({
        success: true,
        data: { tenantId: 'tenant-1', patientId: 7 },
      });
      expect(patientRepo.getPatientById).toHaveBeenCalledWith(7, 'tenant-1');
    });
  });

  describe('validateDeletePatientDocument', () => {
    it('should reject an invalid document ID without touching the repository', async () => {
      await expect(validateDeletePatientDocument(7, 'abc', 'tenant-1')).resolves.toEqual({
        success: false,
        errors: ['Document abc is Invalid.'],
      });
      expect(patientRepo.getPatientById).not.toHaveBeenCalled();
      expect(documentRepo.findById).not.toHaveBeenCalled();
    });

    it('should return not found when the Patient is missing', async () => {
      patientRepo.getPatientById.mockResolvedValue(undefined);

      await expect(validateDeletePatientDocument(7, 4, 'tenant-1')).resolves.toEqual(
        patientNotFound
      );
      expect(documentRepo.findById).not.toHaveBeenCalled();
    });

    it.each([
      ['is missing', undefined],
      ['belongs to another Patient', { id: 4, patientId: 99 }],
    ])('should return not found when the document %s', async (_label, document) => {
      documentRepo.findById.mockResolvedValue(document as never);

      await expect(validateDeletePatientDocument(7, 4, 'tenant-1')).resolves.toEqual({
        success: false,
        errors: ['Document not found'],
        status: StatusCodes.NOT_FOUND,
      });
    });

    it('should return the identifiers on success', async () => {
      await expect(validateDeletePatientDocument('7', '4', 'tenant-1')).resolves.toEqual({
        success: true,
        data: { tenantId: 'tenant-1', patientId: 7, documentId: 4 },
      });
    });
  });
});
