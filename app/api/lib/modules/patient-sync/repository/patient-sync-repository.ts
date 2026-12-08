import { and, eq, inArray, or, sql } from 'drizzle-orm';

import { db } from '@/app/db';
import { country as countryTable } from '@/app/db/schema/country';
import { language as languageTable } from '@/app/db/schema/language';
import { nationality as nationalityTable } from '@/app/db/schema/nationality';
import { patient as patientTable } from '@/app/db/schema/patient';
import { religion as religionTable } from '@/app/db/schema/religion';
import { state as stateTable } from '@/app/db/schema/state';
import type { SourceStamp } from '../../source-sync/schemas/source-sync-schema';
import type { SyncedPatient, SyncedPatientValues } from '../schemas/patient-sync-schema';

// A message only lands when it is newer than what the Patient already holds: a higher
// sourceVersion, or the same version with different content. Checking it in the UPDATE
// itself means two workers racing on one Source Patient cannot roll it backwards.
function isNewerThanStored(stamp: SourceStamp) {
  return sql`(
    ${patientTable.sourceVersion} is null
    or ${patientTable.sourceVersion} < ${stamp.sourceVersion}
    or (${patientTable.sourceVersion} = ${stamp.sourceVersion}
      and ${patientTable.sourceHash} is distinct from ${stamp.sourceHash})
  )`;
}

const syncedPatientColumns = {
  id: patientTable.id,
  mrn: patientTable.mrn,
  isActive: patientTable.isActive,
  sourceId: patientTable.sourceId,
  isDeleted: patientTable.isDeleted,
  sourceHash: patientTable.sourceHash,
  sourceVersion: patientTable.sourceVersion,
};

/** The Patient a Source Patient became, deleted or not. */
async function findPatientBySourceId(
  tenantId: string,
  sourceId: number
): Promise<SyncedPatient | undefined> {
  const [row] = await db
    .select(syncedPatientColumns)
    .from(patientTable)
    .where(and(eq(patientTable.tenantId, tenantId), eq(patientTable.sourceId, sourceId)))
    .limit(1);

  return row;
}

/** The Patient holding an MRN, deleted or not: an MRN is never reused within a Tenant. */
async function findPatientByMrn(tenantId: string, mrn: string): Promise<SyncedPatient | undefined> {
  const [row] = await db
    .select(syncedPatientColumns)
    .from(patientTable)
    .where(
      and(
        eq(patientTable.tenantId, tenantId),
        eq(sql`lower(${patientTable.mrn})`, mrn.toLowerCase())
      )
    )
    .limit(1);

  return row;
}

type NamedReference =
  typeof nationalityTable | typeof religionTable | typeof languageTable | typeof countryTable;

// Global reference data matched by name or code, case-insensitively. The first key that
// matches wins, so the Source System's own spelling beats an alias.
async function findReferenceId(table: NamedReference, keys: string[]) {
  if (keys.length === 0) {
    return undefined;
  }

  const rows = await db
    .select({ id: table.id, name: table.name, code: table.code })
    .from(table)
    .where(
      and(
        eq(table.isDeleted, false),
        or(inArray(sql`lower(${table.name})`, keys), inArray(sql`lower(${table.code})`, keys))
      )
    );

  for (const key of keys) {
    const match = rows.find(
      (row) => row.name.toLowerCase() === key || row.code.toLowerCase() === key
    );

    if (match) {
      return match.id;
    }
  }

  return undefined;
}

const findNationalityId = (keys: string[]) => findReferenceId(nationalityTable, keys);
const findReligionId = (keys: string[]) => findReferenceId(religionTable, keys);
const findLanguageId = (keys: string[]) => findReferenceId(languageTable, keys);
const findCountryId = (keys: string[]) => findReferenceId(countryTable, keys);

/** A state or emirate by name, within its country when the country is known. */
async function findStateId(
  name: string,
  countryId: number | null
): Promise<{ id: number; countryId: number } | undefined> {
  const [row] = await db
    .select({ id: stateTable.id, countryId: stateTable.countryId })
    .from(stateTable)
    .where(
      and(
        eq(stateTable.isDeleted, false),
        eq(sql`lower(${stateTable.name})`, name.toLowerCase()),
        countryId === null ? undefined : eq(stateTable.countryId, countryId)
      )
    )
    .limit(1);

  return row;
}

function stampColumns(stamp: SourceStamp) {
  return {
    sourceId: stamp.sourceId,
    sourceHash: stamp.sourceHash,
    sourceVersion: stamp.sourceVersion,
  };
}

async function createSyncedPatient(
  tenantId: string,
  stamp: SourceStamp,
  values: SyncedPatientValues
): Promise<number> {
  const [created] = await db
    .insert(patientTable)
    .values({ ...values, ...stampColumns(stamp), tenantId })
    .returning({ id: patientTable.id });

  return created.id;
}

/**
 * Writes the Source Patient over its Patient, restoring it if it was deleted, and links a
 * Patient registered in the EMR under the same MRN. Returns undefined when a newer message
 * already reached the Patient.
 */
async function updateSyncedPatient(
  tenantId: string,
  patientId: number,
  stamp: SourceStamp,
  values: SyncedPatientValues
): Promise<number | undefined> {
  const [updated] = await db
    .update(patientTable)
    .set({
      ...values,
      ...stampColumns(stamp),
      deletedOn: null,
      isDeleted: false,
      modifiedOn: new Date(),
    })
    .where(
      and(
        eq(patientTable.id, patientId),
        eq(patientTable.tenantId, tenantId),
        isNewerThanStored(stamp)
      )
    )
    .returning({ id: patientTable.id });

  return updated?.id;
}

/** Soft-deletes the Patient; returns false when a newer message already reached it. */
async function removeSyncedPatient(
  tenantId: string,
  patientId: number,
  stamp: SourceStamp
): Promise<boolean> {
  const now = new Date();
  const [removed] = await db
    .update(patientTable)
    .set({
      sourceHash: stamp.sourceHash,
      sourceVersion: stamp.sourceVersion,
      isDeleted: true,
      modifiedOn: now,
      deletedOn: sql`coalesce(${patientTable.deletedOn}, ${now})`,
    })
    .where(
      and(
        eq(patientTable.id, patientId),
        eq(patientTable.tenantId, tenantId),
        isNewerThanStored(stamp)
      )
    )
    .returning({ id: patientTable.id });

  return removed !== undefined;
}

export const patientSyncRepository = {
  findStateId,
  findCountryId,
  findLanguageId,
  findReligionId,
  findPatientByMrn,
  findNationalityId,
  createSyncedPatient,
  updateSyncedPatient,
  removeSyncedPatient,
  findPatientBySourceId,
};
