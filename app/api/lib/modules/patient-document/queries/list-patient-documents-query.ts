import type { ListQueryResult } from '@/app/api/lib/utils/types';
import { patientDocumentRepository } from '../repository/patient-document-repository';
import type { PatientDocument } from '../schemas/patient-document-schema';
import { validateListPatientDocuments } from '../validator/list-patient-documents-validator';

export async function listPatientDocumentsQuery(
  patientId: unknown,
  tenantId: string
): Promise<ListQueryResult<PatientDocument>> {
  const validationResult = await validateListPatientDocuments(patientId, tenantId);

  if (!validationResult.success) {
    return { success: false, errors: validationResult.errors, status: validationResult.status };
  }

  const documents = await patientDocumentRepository.listByPatient(
    validationResult.data.tenantId,
    validationResult.data.patientId
  );

  return { success: true, data: documents, total: documents.length };
}
