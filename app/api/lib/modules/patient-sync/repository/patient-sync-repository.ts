import { and, eq, inArray, or, sql } from 'drizzle-orm';

import { db } from '@/app/db';
import { country as countryTable } from '@/app/db/schema/country';
import { language as languageTable } from '@/app/db/schema/language';
import { nationality as nationalityTable } from '@/app/db/schema/nationality';
import {
  patient as patientTable,
  patientMrnCounter as patientMrnCounterTable,
} from '@/app/db/schema/patient';
import { religion as religionTable } from '@/app/db/schema/religion';
import { state as stateTable } from '@/app/db/schema/state';
import { lockGeneratedPatientMrns } from '../../patient/repository/patient-mrn';
import type { SourceStamp } from '../../source-sync/schemas/source-sync-schema';
import type { SyncedPatient, SyncedPatientValues } from '../schemas/patient-sync-schema';

// A message only lands when it is newer than what the Patient already holds: a higher
// sourceVersion, or the same version with different content (a deleted row needs a higher
// version, as isStaleChange explains). Checking it in the UPDATE
// itself means two workers racing on one Source Patient cannot roll it backwards.
function isNewerThanStored(stamp: SourceStamp) {
  return sql`(
    ${patientTable.sourceVersion} is null
    or ${patientTable.sourceVersion} < ${stamp.sourceVersion}
    or (${patientTable.sourceVersion} = ${stamp.sourceVersion}
      and not ${patientTable.isDeleted}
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

/**
 * A state or emirate by name, within its country when the country is known. Without a
 * country, a name that several countries share matches none, so no country is guessed.
 */
async function findStateId(
  name: string,
  countryId: number | null
): Promise<{ id: number; countryId: number } | undefined> {
  const rows = await db
    .select({ id: stateTable.id, countryId: stateTable.countryId })
    .from(stateTable)
    .where(
      and(
        eq(stateTable.isDeleted, false),
        eq(sql`lower(${stateTable.name})`, name.toLowerCase()),
        countryId === null ? undefined : eq(stateTable.countryId, countryId)
      )
    )
    .limit(2);

  return rows.length === 1 ? rows[0] : undefined;
}

function stampColumns(stamp: SourceStamp) {
  return {
    sourceId: stamp.sourceId,
    sourceHash: stamp.sourceHash,
    sourceVersion: stamp.sourceVersion,
  };
}

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

const GENERATED_MRN_PATTERN = /^MRN-(\d{1,10})$/i;
// The counter is a PostgreSQL integer (at most 2147483647). A synced MRN past this number is
// left alone: moving the counter there would leave registration too little room before it
// overflows, and registration would need about a billion more Patients to reach that MRN.
const MAX_RESERVED_MRN_NUMBER = 999_999_999;
// Registration's first MRN is MRN-1001 (the counter starts there when it has no row yet).
const FIRST_GENERATED_MRN_NUMBER = 1001;

/**
 * Moves the Tenant's MRN counter past a synced MRN written in registration's own MRN-NNNN form,
 * so registration never generates an MRN a synced Patient already holds.
 */
/**
 * Takes registration's MRN lock before a synced MRN in the MRN-NNNN form is written, so a
 * registration that has just picked the same MRN finishes first instead of deadlocking.
 */
async function lockIfGeneratedMrn(tx: Transaction, tenantId: string, mrn: string) {
  if (GENERATED_MRN_PATTERN.test(mrn)) {
    await lockGeneratedPatientMrns(tx, tenantId);
  }
}

async function reserveGeneratedMrn(tx: Transaction, tenantId: string, mrn: string) {
  const match = GENERATED_MRN_PATTERN.exec(mrn);
  const number = match ? Number(match[1]) : NaN;

  if (!Number.isSafeInteger(number) || number < 1 || number > MAX_RESERVED_MRN_NUMBER) {
    return;
  }

  await tx
    .insert(patientMrnCounterTable)
    .values({ tenantId, lastNumber: Math.max(number, FIRST_GENERATED_MRN_NUMBER - 1) })
    .onConflictDoUpdate({
      target: patientMrnCounterTable.tenantId,
      set: { lastNumber: sql`greatest(${patientMrnCounterTable.lastNumber}, ${number})` },
    });
}

async function createSyncedPatient(
  tenantId: string,
  stamp: SourceStamp,
  values: SyncedPatientValues
): Promise<number> {
  return db.transaction(async (tx) => {
    await lockIfGeneratedMrn(tx, tenantId, values.mrn);

    const [created] = await tx
      .insert(patientTable)
      .values({
        ...values,
        ...stampColumns(stamp),
        tenantId,
        ...(values.isActive ? {} : { deactivatedAt: new Date() }),
      })
      .returning({ id: patientTable.id });

    await reserveGeneratedMrn(tx, tenantId, values.mrn);

    return created.id;
  });
}

// The Patient Timeline places activity changes by these stamps (ADR 0041). They are worked out
// from the stored isActive of the row being updated, not from what validation read, so an EMR
// user's change in between is not lost, and only a real change of isActive is stamped.
function activityStamps(isActive: boolean, now: Date) {
  const at = sql`${now.toISOString()}::timestamptz`;

  return isActive
    ? {
        reactivatedAt: sql`case when not ${patientTable.isActive} then ${at} else ${patientTable.reactivatedAt} end`,
      }
    : {
        deactivatedAt: sql`case when ${patientTable.isActive} then ${at} else ${patientTable.deactivatedAt} end`,
      };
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
  return db.transaction(async (tx) => {
    await lockIfGeneratedMrn(tx, tenantId, values.mrn);

    const now = new Date();
    const [updated] = await tx
      .update(patientTable)
      .set({
        ...values,
        ...stampColumns(stamp),
        ...activityStamps(values.isActive, now),
        deletedOn: null,
        isDeleted: false,
        modifiedOn: now,
      })
      .where(
        and(
          eq(patientTable.id, patientId),
          eq(patientTable.tenantId, tenantId),
          isNewerThanStored(stamp)
        )
      )
      .returning({ id: patientTable.id });

    if (updated) {
      await reserveGeneratedMrn(tx, tenantId, values.mrn);
    }

    return updated?.id;
  });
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
