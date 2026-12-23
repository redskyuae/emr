import { beforeEach, describe, expect, it } from 'vitest';

import { db } from '@/app/db';
import { organization } from '@/app/db/schema/auth';
import { patientRepository } from '../../patient/repository/patient-repository';
import type { CreatePatientData } from '../../patient/schemas/patient-schema';
import { patientDocumentRepository } from './patient-document-repository';

const tenantA = 'tenant-a-test';
const tenantB = 'tenant-b-test';

const metadata = (fileName: string) => ({
  fileName,
  fileUrl: `https://abc.public.blob.vercel-storage.com/tenants/${tenantA}/patient-documents/${fileName}`,
  contentType: 'application/pdf',
  fileSize: 2048,
});

async function createPatient(overrides: Partial<CreatePatientData> = {}) {
  const patient = await patientRepository.createPatient({
    tenantId: tenantA,
    firstName: 'Asha',
    lastName: 'Rao',
    gender: 'female',
    dateOfBirth: '1990-05-14',
    phone: '+919876543210',
    ...overrides,
  } as CreatePatientData);

  return patient.id;
}

function addDocument(patientId: number, fileName: string) {
  return patientDocumentRepository.addDocument({
    tenantId: tenantA,
    patientId,
    ...metadata(fileName),
  });
}

describe('Patient Document repository', () => {
  beforeEach(async () => {
    await db
      .insert(organization)
      .values([tenantA, tenantB].map((id) => ({ id, name: id, slug: id, createdAt: new Date() })));
  });

  it('should add documents and list them in upload order for one Patient', async () => {
    const patientId = await createPatient();
    const otherPatientId = await createPatient();
    const first = await addDocument(patientId, 'passport.pdf');
    const second = await addDocument(patientId, 'insurance.pdf');
    await addDocument(otherPatientId, 'other.pdf');

    await expect(patientDocumentRepository.listByPatient(tenantA, patientId)).resolves.toEqual([
      { ...metadata('passport.pdf'), id: first.id, patientId, createdOn: expect.any(Date) },
      { ...metadata('insurance.pdf'), id: second.id, patientId, createdOn: expect.any(Date) },
    ]);
  });

  it('should isolate reads and deletes by Tenant', async () => {
    const patientId = await createPatient();
    const { id } = await addDocument(patientId, 'passport.pdf');

    await expect(patientDocumentRepository.listByPatient(tenantB, patientId)).resolves.toEqual([]);
    await expect(patientDocumentRepository.findById(id, tenantB)).resolves.toBeUndefined();
    await expect(patientDocumentRepository.deleteDocument(id, tenantB)).resolves.toBeUndefined();
    await expect(patientDocumentRepository.findById(id, tenantA)).resolves.toBeDefined();
  });

  it('should exclude deleted documents from reads and delete a document once', async () => {
    const patientId = await createPatient();
    const { id } = await addDocument(patientId, 'passport.pdf');

    await expect(patientDocumentRepository.deleteDocument(id, tenantA)).resolves.toMatchObject({
      id,
    });
    await expect(patientDocumentRepository.findById(id, tenantA)).resolves.toBeUndefined();
    await expect(patientDocumentRepository.listByPatient(tenantA, patientId)).resolves.toEqual([]);
    await expect(patientDocumentRepository.deleteDocument(id, tenantA)).resolves.toBeUndefined();
  });

  it('should report a file in use until its last document is deleted', async () => {
    const patientId = await createPatient();
    const first = await addDocument(patientId, 'passport.pdf');
    const second = await addDocument(patientId, 'passport.pdf');
    const { fileUrl } = metadata('passport.pdf');

    await patientDocumentRepository.deleteDocument(first.id, tenantA);
    await expect(patientDocumentRepository.isFileInUse(fileUrl, tenantA)).resolves.toBe(true);
    await expect(patientDocumentRepository.isFileInUse(fileUrl, tenantB)).resolves.toBe(false);

    await patientDocumentRepository.deleteDocument(second.id, tenantA);
    await expect(patientDocumentRepository.isFileInUse(fileUrl, tenantA)).resolves.toBe(false);
  });

  it('should create a Patient together with the documents attached at registration', async () => {
    const patientId = await createPatient({
      documents: [metadata('passport.pdf'), metadata('insurance.pdf')],
    });

    await expect(
      patientDocumentRepository.listByPatient(tenantA, patientId)
    ).resolves.toMatchObject([{ fileName: 'passport.pdf' }, { fileName: 'insurance.pdf' }]);
  });

  it('should not leave a Patient behind when a registration document cannot be saved', async () => {
    await expect(createPatient({ documents: [metadata('a'.repeat(256))] })).rejects.toThrow();

    const patients = await patientRepository.getPatients({ tenantId: tenantA, page: 1, limit: 10 });
    expect(patients.total).toBe(0);
  });

  it('should write nothing for an empty document list', async () => {
    const patientId = await createPatient();

    await patientDocumentRepository.insertMany(db, tenantA, patientId, []);

    await expect(patientDocumentRepository.listByPatient(tenantA, patientId)).resolves.toEqual([]);
  });
});
