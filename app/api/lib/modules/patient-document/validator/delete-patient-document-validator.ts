import { StatusCodes } from 'http-status-codes';

import type { ValidationResult } from '@/app/api/lib/utils/types';
import { validatePatientExists } from '../../patient/validator/patient-existence-validator';
import { patientDocumentRepository } from '../repository/patient-document-repository';
import {
  patientDocumentIdSchema,
  type DeletePatientDocumentParams,
} from '../schemas/patient-document-schema';

export async function validateDeletePatientDocument(
  patientId: unknown,
  documentId: unknown,
  tenantId: string
): Promise<ValidationResult<DeletePatientDocumentParams>> {
  const documentIdResult = patientDocumentIdSchema.safeParse(documentId);

  if (!documentIdResult.success) {
    return { success: false, errors: [`Document ${String(documentId)} is Invalid.`] };
  }

  const patientResult = await validatePatientExists(patientId, tenantId);

  if (!patientResult.success) {
    return patientResult;
  }

  const document = await patientDocumentRepository.findById(documentIdResult.data, tenantId);

  // Scope the document to the Patient in the path so a document cannot be deleted
  // through an unrelated Patient's URL.
  if (!document || document.patientId !== patientResult.data) {
    return { success: false, errors: ['Document not found'], status: StatusCodes.NOT_FOUND };
  }

  return {
    success: true,
    data: { tenantId, patientId: patientResult.data, documentId: documentIdResult.data },
  };
}
