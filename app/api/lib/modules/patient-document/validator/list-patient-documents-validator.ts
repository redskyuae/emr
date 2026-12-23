import type { ValidationResult } from '@/app/api/lib/utils/types';
import { validatePatientExists } from '../../patient/validator/patient-existence-validator';
import type { ListPatientDocumentsParams } from '../schemas/patient-document-schema';

export async function validateListPatientDocuments(
  patientId: unknown,
  tenantId: string
): Promise<ValidationResult<ListPatientDocumentsParams>> {
  const patientResult = await validatePatientExists(patientId, tenantId);

  if (!patientResult.success) {
    return patientResult;
  }

  return { success: true, data: { tenantId, patientId: patientResult.data } };
}
