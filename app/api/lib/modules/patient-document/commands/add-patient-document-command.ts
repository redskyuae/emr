import type { CommandResult } from '@/app/api/lib/utils/types';
import { patientDocumentRepository } from '../repository/patient-document-repository';
import type { PatientDocument } from '../schemas/patient-document-schema';
import { validateAddPatientDocument } from '../validator/add-patient-document-validator';

export async function addPatientDocumentCommand(
  patientId: unknown,
  tenantId: string,
  payload: unknown
): Promise<CommandResult<PatientDocument>> {
  const validationResult = await validateAddPatientDocument(patientId, tenantId, payload);

  if (!validationResult.success) {
    return { success: false, errors: validationResult.errors, status: validationResult.status };
  }

  const created = await patientDocumentRepository.addDocument(validationResult.data);

  return { success: true, data: created };
}
