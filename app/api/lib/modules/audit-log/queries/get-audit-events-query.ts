import type { ListQueryResult } from '@/app/api/lib/utils/types';
import { DEFAULT_TENANT_TIME_ZONE } from '@/lib/tenant-time-zone';
import { tenantRepository } from '../../tenant/repository/tenant-repository';
import { auditLogRepository } from '../repository/audit-log-repository';
import type { AuditEventListItem } from '../schemas/audit-log-schema';
import { validateGetAuditEvents } from '../validator/get-audit-events-validator';

export async function getAuditEventsQuery(
  filters: unknown,
  tenantId: unknown
): Promise<ListQueryResult<AuditEventListItem>> {
  const validationResult = validateGetAuditEvents(filters, tenantId);

  if (!validationResult.success) {
    return { success: false, errors: validationResult.errors };
  }

  const tenant = await tenantRepository.getTenantById(validationResult.data.tenantId);
  const { data, total } = await auditLogRepository.getAuditEvents({
    ...validationResult.data,
    timeZone: tenant?.timeZone ?? DEFAULT_TENANT_TIME_ZONE,
  });

  return { success: true, data, total };
}
