import type { SingleQueryResult } from '@/app/api/lib/utils/types';
import { validatePatientExists } from '../../patient/validator/patient-existence-validator';
import { visitRepository } from '../repository/visit-repository';
import type { Visit } from '../schemas/visit-schema';

/** The Patient's Active Visit, or `null` when a new Visit may be created for them (ADR 0031). */
export async function getActiveVisitQuery(
  patientId: unknown,
  tenantId: string
): Promise<SingleQueryResult<Visit | null>> {
  const patientResult = await validatePatientExists(patientId, tenantId);

  if (!patientResult.success) {
    return { success: false, errors: patientResult.errors, status: patientResult.status };
  }

  const visit = await visitRepository.findActiveVisitByPatientId(tenantId, patientResult.data);

  return { success: true, data: visit ?? null };
}
