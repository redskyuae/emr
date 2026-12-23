import type { CommandResult } from '@/app/api/lib/utils/types';
import type { SourceSyncContext } from '../../source-sync/schemas/source-sync-schema';
import { treatmentSyncRepository } from '../repository/treatment-sync-repository';
import { validateLinkSourceVisitSessions } from '../validator/treatment-sync-validator';

/**
 * Links the sessions the Source System completed in a Source Visit, and the plans it assigned
 * in it, to that Visit once Visit Sync has brought it in. Returns the Source ids of the
 * sessions it linked.
 */
export async function linkSourceVisitSessionsCommand(
  input: { visitSourceId: number },
  context: SourceSyncContext
): Promise<CommandResult<number[]>> {
  const validation = validateLinkSourceVisitSessions(input);

  if (!validation.success) return validation;

  const { visitSourceId } = validation.data;
  const visit = await treatmentSyncRepository.findVisitBySourceId(context.tenantId, visitSourceId);

  if (!visit) return { success: true, data: [] };

  await treatmentSyncRepository.linkSourceVisitPlans(context.tenantId, visitSourceId, visit);

  return {
    success: true,
    data: await treatmentSyncRepository.linkSourceVisitSessions(
      context.tenantId,
      visitSourceId,
      visit
    ),
  };
}
