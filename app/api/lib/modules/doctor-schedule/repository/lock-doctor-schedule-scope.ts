import { sql } from 'drizzle-orm';

import { db } from '@/app/db';

export type ScheduleTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Serializes changes to one Doctor's schedules, Regular and Custom alike, until the transaction
 * ends, so two people editing the same Doctor cannot leave overlapping periods behind.
 */
export async function lockDoctorScheduleScope(
  tx: ScheduleTransaction,
  tenantId: string,
  doctorId: number
) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${tenantId}), ${doctorId})`);
}
