import { StatusCodes } from 'http-status-codes';

import type { CommandResult } from '@/app/api/lib/utils/types';
import { deletePatientDocumentBlob } from '@/app/api/lib/storage/patient-document-storage';
import { patientDocumentRepository } from '../repository/patient-document-repository';
import type { PatientDocument } from '../schemas/patient-document-schema';
import { validateDeletePatientDocument } from '../validator/delete-patient-document-validator';

export async function deletePatientDocumentCommand(
  patientId: unknown,
  documentId: unknown,
  tenantId: string
): Promise<CommandResult<PatientDocument>> {
  const validationResult = await validateDeletePatientDocument(patientId, documentId, tenantId);

  if (!validationResult.success) {
    return { success: false, errors: validationResult.errors, status: validationResult.status };
  }

  const deleted = await patientDocumentRepository.deleteDocument(
    validationResult.data.documentId,
    validationResult.data.tenantId
  );

  if (!deleted) {
    return { success: false, errors: ['Document not found'], status: StatusCodes.NOT_FOUND };
  }

  // The row is gone as far as the app is concerned; free the underlying blob too.
  await deletePatientDocumentBlob(deleted.fileUrl);

  return { success: true, data: deleted };
}
