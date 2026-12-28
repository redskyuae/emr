import { describeError } from '@/app/api/lib/utils/db-errors';
import type { CommandResult } from '@/app/api/lib/utils/types';
import { tenantRepository } from '../../tenant/repository/tenant-repository';
import {
  appointmentStatusSyncRepository,
  type SettledAppointments,
} from '../repository/appointment-status-sync-repository';
import { tenantLocalDateTime } from '../schemas/appointment-slot';
import type { SettleAppointmentsInput } from '../schemas/settle-appointments-schema';
import { validateSettleAppointments } from '../validator/settle-appointments-validator';

/** Counts over every active Tenant; `failedTenants` were left for the next run. */
export type SettleAppointmentsResult = SettledAppointments & {
  tenants: number;
  failedTenants: number;
};

/**
 * Catches Procedure Appointments up with their Sessions and marks missed Appointments No Show,
 * for every active Tenant. A day counts as over in the Tenant's own time zone. One Tenant's
 * failure does not hold back the others.
 */
export async function settleAppointmentsCommand(
  input: SettleAppointmentsInput,
  { logError }: { logError: (record: { tenantId: string; error: string }) => void }
): Promise<CommandResult<SettleAppointmentsResult>> {
  const validation = validateSettleAppointments(input);

  if (!validation.success) return validation;

  const tenants = await tenantRepository.getActiveTenantTimeZones();
  const totals = { noShows: 0, checkedIn: 0, completed: 0, failedTenants: 0 };

  for (const { id, timeZone } of tenants) {
    try {
      const { date } = tenantLocalDateTime(validation.data.now, timeZone);
      const settled = await appointmentStatusSyncRepository.settleAppointments(id, date);

      totals.noShows += settled.noShows;
      totals.checkedIn += settled.checkedIn;
      totals.completed += settled.completed;
    } catch (error) {
      totals.failedTenants += 1;
      logError({ tenantId: id, error: describeError(error) });
    }
  }

  return { success: true, data: { tenants: tenants.length, ...totals } };
}
