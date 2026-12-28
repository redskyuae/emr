import type { SettleAppointmentsResult } from '@/app/api/lib/modules/appointment/commands/settle-appointments-command';

/** GET /api/v1/appointments/settle: what the scheduled job changed, over every Tenant. */
export type SettleAppointmentsResponse = {
  data: SettleAppointmentsResult;
};
