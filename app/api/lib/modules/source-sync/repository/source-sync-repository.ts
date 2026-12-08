import { and, eq, sql } from 'drizzle-orm';

import { db } from '@/app/db';
import { sourceSyncRemoval as sourceSyncRemovalTable } from '@/app/db/schema/source-sync-removal';
import type { SourceRecordType, SourceStamp } from '../schemas/source-sync-schema';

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
 * recorded one; an older or repeated one leaves it as it is.
 */
async function recordRemoval(
  tenantId: string,
  recordType: SourceRecordType,
  stamp: SourceStamp
): Promise<void> {
  await db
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
    });
}

export const sourceSyncRepository = {
  findRemoval,
  recordRemoval,
};
