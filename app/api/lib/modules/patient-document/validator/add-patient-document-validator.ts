import type { ValidationResult } from '@/app/api/lib/utils/types';
import { formatValidationErrors } from '@/app/api/lib/utils/utils';
import { validatePatientExists } from '../../patient/validator/patient-existence-validator';
import {
  isPatientDocumentUrl,
  patientDocumentMetadataSchema,
  patientDocumentUrlError,
  type ValidatedAddPatientDocumentData,
} from '../schemas/patient-document-schema';

export async function validateAddPatientDocument(
  patientId: unknown,
  tenantId: string,
  payload: unknown
): Promise<ValidationResult<ValidatedAddPatientDocumentData>> {
  const payloadResult = patientDocumentMetadataSchema.safeParse(payload);

  if (!payloadResult.success) {
    return { success: false, errors: formatValidationErrors(payloadResult.error) };
  }

  if (!isPatientDocumentUrl(payloadResult.data.fileUrl, tenantId)) {
    return { success: false, errors: [patientDocumentUrlError(payloadResult.data.fileName)] };
  }

  const patientResult = await validatePatientExists(patientId, tenantId);

  if (!patientResult.success) {
    return patientResult;
  }

  return {
    success: true,
    data: { ...payloadResult.data, tenantId, patientId: patientResult.data },
  };
}
