import { and, eq, sql } from 'drizzle-orm';

import { db } from '@/app/db';
import { sourceSyncRemoval as sourceSyncRemovalTable } from '@/app/db/schema/source-sync-removal';
import { sourceSyncStatus as sourceSyncStatusTable } from '@/app/db/schema/source-sync-status';
import type { SourceRecordType, SourceStamp } from '../schemas/source-sync-schema';
import type { SourceSyncOutcome, SourceSyncStatus } from '../schemas/source-sync-status-schema';

type SourceRemoval = { sourceVersion: number; sourceHash: string };

/** The removal recorded for a Source record the EMR never stored, if any. */
async function findRemoval(
  tenantId: string,
  recordType: SourceRecordType,
  sourceId: number
): Promise<SourceRemoval | undefined> {
  const [row] = await db
    .select({
      sourceHash: sourceSyncRemovalTable.sourceHash,
      sourceVersion: sourceSyncRemovalTable.sourceVersion,
    })
    .from(sourceSyncRemovalTable)
    .where(
      and(
        eq(sourceSyncRemovalTable.tenantId, tenantId),
        eq(sourceSyncRemovalTable.recordType, recordType),
        eq(sourceSyncRemovalTable.sourceId, sourceId)
      )
    )
    .limit(1);

  return row;
}

/**
 * Records that a Source record the EMR never stored was removed. A newer removal replaces the
 * recorded one; an older or repeated one leaves it as it is. Returns whether it wrote a row.
 */
async function recordRemoval(
  tenantId: string,
  recordType: SourceRecordType,
  stamp: SourceStamp,
  // A caller's transaction, so the removal commits with the write that needs it.
  executor: Pick<typeof db, 'insert'> = db
): Promise<boolean> {
  const written = await executor
    .insert(sourceSyncRemovalTable)
    .values({
      tenantId,
      recordType,
      sourceId: stamp.sourceId,
      sourceHash: stamp.sourceHash,
      sourceVersion: stamp.sourceVersion,
    })
    .onConflictDoUpdate({
      target: [
        sourceSyncRemovalTable.tenantId,
        sourceSyncRemovalTable.recordType,
        sourceSyncRemovalTable.sourceId,
      ],
      set: {
        removedOn: new Date(),
        sourceHash: stamp.sourceHash,
        sourceVersion: stamp.sourceVersion,
      },
      setWhere: sql`${sourceSyncRemovalTable.sourceVersion} < ${stamp.sourceVersion}
        or (${sourceSyncRemovalTable.sourceVersion} = ${stamp.sourceVersion}
          and ${sourceSyncRemovalTable.sourceHash} <> ${stamp.sourceHash})`,
    })
    .returning({ id: sourceSyncRemovalTable.id });

  return written.length > 0;
}

/**
 * Runs `work` only while no other drain of the Tenant's Source Sync queue is running, so two
 * overlapping scheduled runs never consume the queue at once. The lock is held by an open
 * transaction for as long as `work` runs; `work` itself writes on other connections. Returns
 * `{ ran: false }` without running `work` when another drain holds the lock.
 */
async function runDrainExclusively<T>(
  tenantId: string,
  work: () => Promise<T>
): Promise<{ ran: true; result: T } | { ran: false }> {
  return db.transaction(async (tx) => {
    const key = `source-sync-drain:${tenantId}`;
    const { rows } = await tx.execute<{ locked: boolean }>(
      sql`select pg_try_advisory_xact_lock(hashtext(${key})) as locked`
    );

    return rows[0]?.locked ? { ran: true as const, result: await work() } : { ran: false as const };
  });
}

/** How the Tenant's last Source Sync delivery went; undefined when none has arrived. */
async function getStatus(tenantId: string): Promise<SourceSyncStatus | undefined> {
  const [row] = await db
    .select({
      lastOutcome: sourceSyncStatusTable.lastOutcome,
      lastSyncedOn: sourceSyncStatusTable.lastSyncedOn,
      lastSucceededOn: sourceSyncStatusTable.lastSucceededOn,
    })
    .from(sourceSyncStatusTable)
    .where(eq(sourceSyncStatusTable.tenantId, tenantId))
    .limit(1);

  return row;
}

/** Overwrites the Tenant's status; a failure keeps the time of the last success. */
async function recordStatus(
  tenantId: string,
  lastOutcome: SourceSyncOutcome,
  lastSyncedOn: Date
): Promise<void> {
  const succeeded = lastOutcome === 'SUCCEEDED' ? { lastSucceededOn: lastSyncedOn } : {};

  await db
    .insert(sourceSyncStatusTable)
    .values({ tenantId, lastOutcome, lastSyncedOn, ...succeeded })
    .onConflictDoUpdate({
      target: sourceSyncStatusTable.tenantId,
      set: { lastOutcome, lastSyncedOn, ...succeeded },
    });
}

export const sourceSyncRepository = {
  getStatus,
  findRemoval,
  recordStatus,
  recordRemoval,
  runDrainExclusively,
};
