import type { CommandResult } from '@/app/api/lib/utils/types';
import type { SourceSyncContext } from '../../source-sync/schemas/source-sync-schema';
import { treatmentSyncRepository } from '../repository/treatment-sync-repository';
import { validateLinkPatientSourceVisitSessions } from '../validator/treatment-sync-validator';

type LinkedVisit = { visitSourceId: number; sessionSourceIds: number[] };

/**
 * Links each of a Patient's Source-completed sessions, and synced plans, whose Source Visit the
 * EMR now has, so a link that failed after its Visit arrived is retried when the Patient is
 * synced again. Returns the sessions it linked, by Source Visit.
 */
export async function linkPatientSourceVisitSessionsCommand(
  input: { patientSourceId: number },
  context: SourceSyncContext
): Promise<CommandResult<LinkedVisit[]>> {
  const validation = validateLinkPatientSourceVisitSessions(input);

  if (!validation.success) return validation;

  const { tenantId } = context;
  const patientId = await treatmentSyncRepository.findPatientIdBySourceId(
    tenantId,
    validation.data.patientSourceId
  );

  if (patientId === undefined) return { success: true, data: [] };

  const linked: LinkedVisit[] = [];

  for (const visitSourceId of await treatmentSyncRepository.findUnlinkedSourceVisitIds(
    tenantId,
    patientId
  )) {
    const visit = await treatmentSyncRepository.findVisitBySourceId(tenantId, visitSourceId);

    if (!visit) continue;

    await treatmentSyncRepository.linkSourceVisitPlans(tenantId, visitSourceId, visit);
    const sessionSourceIds = await treatmentSyncRepository.linkSourceVisitSessions(
      tenantId,
      visitSourceId,
      visit
    );

    if (sessionSourceIds.length > 0) linked.push({ visitSourceId, sessionSourceIds });
  }

  return { success: true, data: linked };
}
