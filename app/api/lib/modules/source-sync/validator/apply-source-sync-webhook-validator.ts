import { StatusCodes } from 'http-status-codes';

import type { ValidationResult } from '@/app/api/lib/utils/types';
import { tenantRepository } from '../../tenant/repository/tenant-repository';
import { decodeAblyWebhookRequest } from '../queue/ably-queue-delivery';
import type { SourceSyncWebhookSettings } from '../queue/source-sync-queue-settings';
import type { SourceSyncContext } from '../schemas/source-sync-schema';

/** The parts of an Ably webhook request the validator reads: its raw body and headers. */
export type AblyWebhookRequest = Parameters<typeof decodeAblyWebhookRequest>[0];

type ValidWebhook = {
  context: SourceSyncContext;
  messages: { data?: unknown }[];
};

/**
 * Checks an Ably webhook request, already known to be signed by Ably, can be applied: its body
 * decodes to Ably channel messages, and the configured Tenant exists. A body that never decodes
 * is a 400, which Ably does not retry; a missing Tenant is a 503, which it does.
 */
export async function validateSourceSyncWebhook(
  settings: Pick<SourceSyncWebhookSettings, 'tenantId'>,
  request: AblyWebhookRequest
): Promise<ValidationResult<ValidWebhook>> {
  const decoded = await decodeAblyWebhookRequest(request);

  if (!decoded.success) {
    return { success: false, errors: [decoded.error], status: StatusCodes.BAD_REQUEST };
  }

  const tenant = await tenantRepository.getTenantById(settings.tenantId);

  if (!tenant) {
    return {
      success: false,
      errors: [`Tenant ${settings.tenantId} was not found.`],
      status: StatusCodes.SERVICE_UNAVAILABLE,
    };
  }

  return {
    success: true,
    data: {
      context: { tenantId: tenant.id, timeZone: tenant.timeZone },
      messages: decoded.messages,
    },
  };
}
