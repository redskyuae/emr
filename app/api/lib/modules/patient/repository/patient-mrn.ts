import { and, eq, sql } from 'drizzle-orm';

import { db } from '@/app/db';
import {
  patient as patientTable,
  patientMrnCounter as patientMrnCounterTable,
} from '@/app/db/schema/patient';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

// Registration's first MRN when the Tenant's counter has no row yet.
const FIRST_MRN_NUMBER = 1001;
// The counter is a PostgreSQL integer column.
const MAX_MRN_NUMBER = 2_147_483_647;

function formatPatientMrn(sequenceNumber: number) {
  return `MRN-${String(sequenceNumber).padStart(4, '0')}`;
}

/**
 * Whether a Patient came from the system used before the EMR. Patient Sync leaves a Source System
 * link, but Patients from the original import have none; those still carry the old system's MRN,
 * while every Patient registered in the EMR gets a generated MRN-NNNN.
 */
export const isLegacyPatient = sql<boolean>`(
  ${patientTable.sourceId} is not null
  or ${patientTable.mrn} !~* '^MRN-[0-9]+$'
)`;

/**
 * Serialises everything that may write a generated-form MRN (MRN-NNNN) in the Tenant until the
 * transaction ends: registration holds it while it picks and inserts an MRN, and Patient Sync
 * takes it before writing such an MRN. Both take it first, so neither waits on the other's
 * Patient row while holding something the other needs.
 */
export async function lockGeneratedPatientMrns(tx: Transaction, tenantId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`patient-mrn:${tenantId}`}))`);
}

/** Advances the Tenant's MRN counter; undefined once it has reached the integer limit. */
async function nextMrnNumber(tx: Transaction, tenantId: string) {
  const [counter] = await tx
    .insert(patientMrnCounterTable)
    .values({ tenantId, lastNumber: FIRST_MRN_NUMBER })
    .onConflictDoUpdate({
      target: patientMrnCounterTable.tenantId,
      set: { lastNumber: sql`${patientMrnCounterTable.lastNumber} + 1` },
      setWhere: sql`${patientMrnCounterTable.lastNumber} < ${MAX_MRN_NUMBER}`,
    })
    .returning({ lastNumber: patientMrnCounterTable.lastNumber });

  return counter?.lastNumber;
}

/** Whether a Patient of the Tenant holds the MRN, deleted Patients included, as the unique index counts them. */
async function isMrnTaken(tx: Transaction, tenantId: string, mrn: string) {
  const [holder] = await tx
    .select({ id: patientTable.id })
    .from(patientTable)
    .where(
      and(eq(patientTable.tenantId, tenantId), sql`lower(${patientTable.mrn}) = lower(${mrn})`)
    )
    .limit(1);

  return holder !== undefined;
}

/**
 * Allocates the next generated MRN (MRN-NNNN) for a Patient registered in the EMR. An MRN some
 * Patient already holds, such as one synced from the Source System, is passed over, so the
 * counter never gets stuck retrying it. The MRN stays the caller's until its transaction ends.
 */
export async function allocatePatientMrn(tx: Transaction, tenantId: string): Promise<string> {
  await lockGeneratedPatientMrns(tx, tenantId);

  for (;;) {
    const number = await nextMrnNumber(tx, tenantId);

    if (number === undefined) {
      throw new Error('The Tenant has no generated Patient MRN left to allocate.');
    }

    const mrn = formatPatientMrn(number);

    if (!(await isMrnTaken(tx, tenantId, mrn))) {
      return mrn;
    }
  }
}
