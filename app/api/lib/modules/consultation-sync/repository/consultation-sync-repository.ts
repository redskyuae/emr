import { and, asc, eq, inArray, isNotNull, isNull, lt, ne, or, sql } from 'drizzle-orm';

import { db } from '@/app/db';
import { ayurvedaDiagnosisCode as ayurvedaDiagnosisCodeTable } from '@/app/db/schema/ayurveda-diagnosis-code';
import { clinicalNote as clinicalNoteTable } from '@/app/db/schema/clinical-note';
import { clinicalNoteType as clinicalNoteTypeTable } from '@/app/db/schema/clinical-note-type';
import { diagnosisCode as diagnosisCodeTable } from '@/app/db/schema/diagnosis-code';
import { doctor as doctorTable } from '@/app/db/schema/doctor';
import { parkedSourceConsultation as parkedSourceConsultationTable } from '@/app/db/schema/parked-source-consultation';
import { patient as patientTable } from '@/app/db/schema/patient';
import { patientVitalSign as patientVitalSignTable } from '@/app/db/schema/patient-vital-sign';
import { sourceSyncRemoval as sourceSyncRemovalTable } from '@/app/db/schema/source-sync-removal';
import { visit as visitTable } from '@/app/db/schema/visit';
import { visitDiagnosis as visitDiagnosisTable } from '@/app/db/schema/visit-diagnosis';
import { sourceSyncRepository } from '../../source-sync/repository/source-sync-repository';
import { MAX_VISIT_DIAGNOSES } from '../../visit-diagnosis/schemas/visit-diagnosis-schema';
import { isBlockedByRemoval, type SourceStamp } from '../../source-sync/schemas/source-sync-schema';
import type {
  ConsultationVisit,
  OtherVisitDiagnosis,
  ParkedConsultation,
  SyncedConsultationNote,
  SyncedConsultationValues,
} from '../schemas/consultation-sync-schema';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

// A message only lands when it is newer than what the Consultation note holds: a higher
// sourceVersion, or the same version with different content (a deleted note needs a higher
// version, as isStaleChange explains). Checking it in the write itself means two subscribers
// racing on one Source Consultation cannot roll it backwards.
function isNewerThanStored(stamp: SourceStamp) {
  return sql`(
    ${clinicalNoteTable.sourceVersion} is null
    or ${clinicalNoteTable.sourceVersion} < ${stamp.sourceVersion}
    or (${clinicalNoteTable.sourceVersion} = ${stamp.sourceVersion}
      and not ${clinicalNoteTable.isDeleted}
      and ${clinicalNoteTable.sourceHash} is distinct from ${stamp.sourceHash})
  )`;
}

/**
 * Serializes every write of one Source Consultation for the rest of the transaction. Its first
 * upsert and a removal of it can both arrive while the EMR holds no note to lock, so without
 * this a removal could be recorded just as an older upsert created the note, leaving it live.
 */
async function lockSourceConsultation(tx: Transaction, tenantId: string, sourceId: number) {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(${`source-consultation:${tenantId}`}), ${sourceId})`
  );
}

// Whether a removal recorded for the consultation (while the EMR held no note) is as new as
// the upsert, which must then not bring the consultation back.
async function isBlockedByRecordedRemoval(tx: Transaction, tenantId: string, stamp: SourceStamp) {
  const [removal] = await tx
    .select({ sourceVersion: sourceSyncRemovalTable.sourceVersion })
    .from(sourceSyncRemovalTable)
    .where(
      and(
        eq(sourceSyncRemovalTable.tenantId, tenantId),
        eq(sourceSyncRemovalTable.recordType, 'consultation'),
        eq(sourceSyncRemovalTable.sourceId, stamp.sourceId)
      )
    )
    .limit(1);

  return removal !== undefined && isBlockedByRemoval(removal, stamp);
}

async function findConsultationNoteBySourceId(
  tenantId: string,
  sourceId: number
): Promise<SyncedConsultationNote | undefined> {
  const [row] = await db
    .select({
      id: clinicalNoteTable.id,
      isDeleted: clinicalNoteTable.isDeleted,
      sourceHash: clinicalNoteTable.sourceHash,
      sourceVersion: clinicalNoteTable.sourceVersion,
    })
    .from(clinicalNoteTable)
    .where(and(eq(clinicalNoteTable.tenantId, tenantId), eq(clinicalNoteTable.sourceId, sourceId)))
    .limit(1);

  return row;
}

/** The live Visit Visit Sync holds for a Source Visit, with its Patient and its Doctor's user. */
async function findVisitBySourceId(
  tenantId: string,
  visitSourceId: number
): Promise<ConsultationVisit | undefined> {
  const [row] = await db
    .select({
      id: visitTable.id,
      patientId: visitTable.patientId,
      patientMrn: patientTable.mrn,
      checkedInAt: visitTable.checkedInAt,
      doctorUserId: doctorTable.userId,
      patientSourceId: patientTable.sourceId,
    })
    .from(visitTable)
    .innerJoin(
      patientTable,
      and(eq(patientTable.id, visitTable.patientId), eq(patientTable.tenantId, tenantId))
    )
    .leftJoin(
      doctorTable,
      and(eq(doctorTable.id, visitTable.doctorId), eq(doctorTable.tenantId, tenantId))
    )
    .where(
      and(
        eq(visitTable.tenantId, tenantId),
        eq(visitTable.sourceId, visitSourceId),
        eq(visitTable.isDeleted, false)
      )
    )
    .limit(1);

  return row ? { ...row, doctorUserId: row.doctorUserId ?? null } : undefined;
}

/** The ids of the Tenant's live Clinical Note Types with these codes, by upper-cased code. */
async function findNoteTypeIdsByCode(
  tenantId: string,
  codes: string[]
): Promise<Map<string, number>> {
  const rows = await db
    .select({ id: clinicalNoteTypeTable.id, code: clinicalNoteTypeTable.code })
    .from(clinicalNoteTypeTable)
    .where(
      and(
        eq(clinicalNoteTypeTable.tenantId, tenantId),
        eq(clinicalNoteTypeTable.isDeleted, false),
        inArray(
          sql`upper(${clinicalNoteTypeTable.code})`,
          codes.map((code) => code.toUpperCase())
        )
      )
    );

  return new Map(rows.map((row) => [row.code.toUpperCase(), row.id]));
}

/** The ids of the Tenant's live ICD-10-CM Diagnosis Codes among these codes, by lower-cased code. */
async function findDiagnosisCodeIds(
  tenantId: string,
  codes: string[]
): Promise<Map<string, number>> {
  if (codes.length === 0) {
    return new Map();
  }

  const rows = await db
    .select({ id: diagnosisCodeTable.id, code: diagnosisCodeTable.code })
    .from(diagnosisCodeTable)
    .where(
      and(
        eq(diagnosisCodeTable.tenantId, tenantId),
        eq(diagnosisCodeTable.isDeleted, false),
        inArray(
          sql`lower(${diagnosisCodeTable.code})`,
          codes.map((code) => code.toLowerCase())
        )
      )
    );

  return new Map(rows.map((row) => [row.code.toLowerCase(), row.id]));
}

/** The ids of the Tenant's live Ayurveda Diagnosis Codes among these codes, by lower-cased code. */
async function findAyurvedaDiagnosisCodeIds(
  tenantId: string,
  codes: string[]
): Promise<Map<string, number>> {
  if (codes.length === 0) {
    return new Map();
  }

  const rows = await db
    .select({ id: ayurvedaDiagnosisCodeTable.id, code: ayurvedaDiagnosisCodeTable.code })
    .from(ayurvedaDiagnosisCodeTable)
    .where(
      and(
        eq(ayurvedaDiagnosisCodeTable.tenantId, tenantId),
        eq(ayurvedaDiagnosisCodeTable.isDeleted, false),
        inArray(
          sql`lower(${ayurvedaDiagnosisCodeTable.code})`,
          codes.map((code) => code.toLowerCase())
        )
      )
    );

  return new Map(rows.map((row) => [row.code.toLowerCase(), row.id]));
}

/**
 * The live Visit Diagnoses on the Visit that this Source Consultation does not own: those
 * entered in the EMR, or written by another consultation.
 */
async function findOtherVisitDiagnoses(
  tenantId: string,
  visitId: number,
  sourceConsultationId: number,
  // A caller's transaction, to read under its locks.
  executor: Pick<typeof db, 'select'> = db
): Promise<OtherVisitDiagnosis[]> {
  return executor
    .select({
      codeSystem: visitDiagnosisTable.codeSystem,
      diagnosisType: visitDiagnosisTable.diagnosisType,
      diagnosisCodeId: visitDiagnosisTable.diagnosisCodeId,
      ayurvedaDiagnosisCodeId: visitDiagnosisTable.ayurvedaDiagnosisCodeId,
    })
    .from(visitDiagnosisTable)
    .where(
      and(
        eq(visitDiagnosisTable.tenantId, tenantId),
        eq(visitDiagnosisTable.visitId, visitId),
        eq(visitDiagnosisTable.isDeleted, false),
        or(
          isNull(visitDiagnosisTable.sourceConsultationId),
          ne(visitDiagnosisTable.sourceConsultationId, sourceConsultationId)
        )
      )
    );
}

// Soft-deletes what the consultation wrote under its Visit last time: its Progress Notes, Vital
// Signs and Visit Diagnoses. Rows entered in the EMR carry no source consultation id.
async function deleteOwnedRows(tx: Transaction, tenantId: string, sourceId: number, now: Date) {
  const removed = { isDeleted: true, modifiedOn: now, deletedOn: now };

  await tx
    .update(clinicalNoteTable)
    .set(removed)
    .where(
      and(
        eq(clinicalNoteTable.tenantId, tenantId),
        eq(clinicalNoteTable.sourceConsultationId, sourceId),
        eq(clinicalNoteTable.isDeleted, false)
      )
    );
  await tx
    .update(patientVitalSignTable)
    .set(removed)
    .where(
      and(
        eq(patientVitalSignTable.tenantId, tenantId),
        eq(patientVitalSignTable.sourceConsultationId, sourceId),
        eq(patientVitalSignTable.isDeleted, false)
      )
    );
  await tx
    .update(visitDiagnosisTable)
    .set(removed)
    .where(
      and(
        eq(visitDiagnosisTable.tenantId, tenantId),
        eq(visitDiagnosisTable.sourceConsultationId, sourceId),
        eq(visitDiagnosisTable.isDeleted, false)
      )
    );
}

/**
 * Locks the Visit the consultation's rows are under now and, for a write, the Visit it goes
 * under. Visit Sync and the Visit editor lock the same row, so a Visit corrected or a diagnosis
 * list saved at the same time either waits for this transaction or is seen by it. Locked in id
 * order, so two consultations moving between the same Visits cannot deadlock.
 */
async function lockConsultationVisits(
  tx: Transaction,
  tenantId: string,
  sourceId: number,
  targetVisitId?: number
) {
  const [note] = await tx
    .select({ visitId: clinicalNoteTable.visitId })
    .from(clinicalNoteTable)
    .where(and(eq(clinicalNoteTable.tenantId, tenantId), eq(clinicalNoteTable.sourceId, sourceId)))
    .limit(1);
  const visitIds = [note?.visitId, targetVisitId].filter((id) => id !== undefined && id !== null);

  if (visitIds.length === 0) {
    return;
  }

  await tx
    .select({ id: visitTable.id })
    .from(visitTable)
    .where(and(eq(visitTable.tenantId, tenantId), inArray(visitTable.id, visitIds)))
    .orderBy(asc(visitTable.id))
    .for('update');
}

// Whether the Visit is still live, with the Patient and Doctor's user the consultation was
// validated against. Visit Sync may have corrected it since, and the notes and vitals would then
// go to the wrong Patient or author. Read once the Visit is locked, so it cannot change again.
async function visitIsUnchanged(
  tx: Transaction,
  tenantId: string,
  values: SyncedConsultationValues
) {
  const [visit] = await tx
    .select({ patientId: visitTable.patientId, doctorUserId: doctorTable.userId })
    .from(visitTable)
    .leftJoin(
      doctorTable,
      and(eq(doctorTable.id, visitTable.doctorId), eq(doctorTable.tenantId, tenantId))
    )
    .where(
      and(
        eq(visitTable.id, values.visitId),
        eq(visitTable.tenantId, tenantId),
        eq(visitTable.isDeleted, false)
      )
    )
    .limit(1);

  return visit?.patientId === values.patientId && visit.doctorUserId === values.authorUserId;
}

// Whether the Visit Diagnoses a consultation is about to write still fit beside the Visit's
// others: no code twice, and no more than the Visit editor saves. They were counted when the
// consultation was validated, so they are counted again here, once the Visit is locked.
async function diagnosesStillFit(
  tx: Transaction,
  tenantId: string,
  sourceId: number,
  values: SyncedConsultationValues
) {
  if (values.diagnoses.length === 0) {
    return true;
  }

  const others = await findOtherVisitDiagnoses(tenantId, values.visitId, sourceId, tx);
  const key = (diagnosis: OtherVisitDiagnosis) =>
    `${diagnosis.codeSystem}:${diagnosis.diagnosisCodeId ?? diagnosis.ayurvedaDiagnosisCodeId}`;
  const onVisit = new Set(others.map(key));

  return (
    others.length + values.diagnoses.length <= MAX_VISIT_DIAGNOSES &&
    !values.diagnoses.some((diagnosis) => onVisit.has(key(diagnosis)))
  );
}

/**
 * Writes a Source Consultation under its Visit in one transaction: its Consultation note,
 * created or updated by source id, then its Progress Notes, Vital Signs and Visit Diagnoses
 * replaced as a set. `stale` means a newer message already reached the note, or a removal at
 * least as new was recorded; `visit-changed` means the Visit was deleted or given another Patient
 * or Doctor since this one was validated, and `diagnoses-changed` that Visit Diagnoses were
 * added there. None of them writes anything.
 */
async function writeSyncedConsultation(
  tenantId: string,
  stamp: SourceStamp,
  values: SyncedConsultationValues
): Promise<{
  result: 'created' | 'updated' | 'stale' | 'visit-changed' | 'diagnoses-changed';
  noteId: number | null;
}> {
  return db.transaction(async (tx) => {
    await lockSourceConsultation(tx, tenantId, stamp.sourceId);

    if (await isBlockedByRecordedRemoval(tx, tenantId, stamp)) {
      return { result: 'stale', noteId: null };
    }

    await lockConsultationVisits(tx, tenantId, stamp.sourceId, values.visitId);

    if (!(await visitIsUnchanged(tx, tenantId, values))) {
      return { result: 'visit-changed', noteId: null };
    }

    if (!(await diagnosesStillFit(tx, tenantId, stamp.sourceId, values))) {
      return { result: 'diagnoses-changed', noteId: null };
    }

    const now = new Date();
    const owner = {
      tenantId,
      visitId: values.visitId,
      patientId: values.patientId,
      authorUserId: values.authorUserId,
      recordedByUserId: values.authorUserId,
    };
    const note = {
      ...owner,
      ...values.consultationNote,
      sourceHash: stamp.sourceHash,
      sourceVersion: stamp.sourceVersion,
    };

    const [written] = await tx
      .insert(clinicalNoteTable)
      .values({ ...note, sourceId: stamp.sourceId })
      .onConflictDoUpdate({
        target: [clinicalNoteTable.tenantId, clinicalNoteTable.sourceId],
        targetWhere: isNotNull(clinicalNoteTable.sourceId),
        set: { ...note, isDeleted: false, deletedOn: null, modifiedOn: now },
        setWhere: isNewerThanStored(stamp),
      })
      // xmax is 0 only on a row this statement inserted.
      .returning({ id: clinicalNoteTable.id, inserted: sql<boolean>`(xmax = 0)` });

    if (!written) {
      return { result: 'stale', noteId: null };
    }

    await deleteOwnedRows(tx, tenantId, stamp.sourceId, now);

    const sourceConsultationId = stamp.sourceId;

    if (values.progressNotes.length > 0) {
      await tx
        .insert(clinicalNoteTable)
        .values(
          values.progressNotes.map((progress) => ({ ...owner, ...progress, sourceConsultationId }))
        );
    }

    if (values.vitalSigns.length > 0) {
      await tx.insert(patientVitalSignTable).values(
        values.vitalSigns.map((vital) => ({
          ...vital,
          tenantId,
          visitId: values.visitId,
          patientId: values.patientId,
          recordedByUserId: values.authorUserId,
          sourceConsultationId,
        }))
      );
    }

    if (values.diagnoses.length > 0) {
      await tx.insert(visitDiagnosisTable).values(
        values.diagnoses.map((diagnosis) => ({
          ...diagnosis,
          tenantId,
          visitId: values.visitId,
          sourceConsultationId,
        }))
      );
    }

    return { result: written.inserted ? 'created' : 'updated', noteId: written.id };
  });
}

// Soft-deletes the Consultation note and everything it wrote, unless a newer message already
// reached the note.
async function removeNote(tx: Transaction, tenantId: string, noteId: number, stamp: SourceStamp) {
  await lockConsultationVisits(tx, tenantId, stamp.sourceId);

  const now = new Date();
  const [removed] = await tx
    .update(clinicalNoteTable)
    .set({
      isDeleted: true,
      modifiedOn: now,
      sourceHash: stamp.sourceHash,
      sourceVersion: stamp.sourceVersion,
      deletedOn: sql`coalesce(${clinicalNoteTable.deletedOn}, ${now})`,
    })
    .where(
      and(
        eq(clinicalNoteTable.id, noteId),
        eq(clinicalNoteTable.tenantId, tenantId),
        isNewerThanStored(stamp)
      )
    )
    .returning({ id: clinicalNoteTable.id });

  if (!removed) {
    return false;
  }

  await deleteOwnedRows(tx, tenantId, stamp.sourceId, now);
  return true;
}

/**
 * Soft-deletes a Source Consultation's Consultation note and everything it wrote under its
 * Visit. Returns false when a newer message already reached the note.
 */
async function deleteSyncedConsultation(
  tenantId: string,
  noteId: number,
  stamp: SourceStamp
): Promise<boolean> {
  return db.transaction(async (tx) => {
    await lockSourceConsultation(tx, tenantId, stamp.sourceId);
    return removeNote(tx, tenantId, noteId, stamp);
  });
}

/**
 * Removes a Source Consultation the EMR held no note for when the removal was validated. Under
 * the consultation's lock it looks again: a note written meanwhile is removed as usual, and
 * otherwise the removal is recorded, so an older upsert arriving later cannot create the note.
 * Returns whether it changed anything, and the note it removed.
 */
async function recordConsultationRemoval(
  tenantId: string,
  stamp: SourceStamp
): Promise<{ removed: boolean; noteId: number | null }> {
  return db.transaction(async (tx) => {
    await lockSourceConsultation(tx, tenantId, stamp.sourceId);

    const [note] = await tx
      .select({ id: clinicalNoteTable.id })
      .from(clinicalNoteTable)
      .where(
        and(
          eq(clinicalNoteTable.tenantId, tenantId),
          eq(clinicalNoteTable.sourceId, stamp.sourceId)
        )
      )
      .limit(1);

    if (note) {
      return { removed: await removeNote(tx, tenantId, note.id, stamp), noteId: note.id };
    }

    return {
      removed: await sourceSyncRepository.recordRemoval(tenantId, 'consultation', stamp, tx),
      noteId: null,
    };
  });
}

/**
 * Holds a Source Consultation until its Visit arrives. A newer message for the same
 * consultation replaces the parked one; an older or repeated one leaves it as it is.
 */
async function parkConsultation(tenantId: string, parked: ParkedConsultation): Promise<void> {
  const { stamp } = parked;

  await db
    .insert(parkedSourceConsultationTable)
    .values({
      tenantId,
      message: parked.message,
      sourceId: stamp.sourceId,
      sourceHash: stamp.sourceHash,
      sourceVersion: stamp.sourceVersion,
      visitSourceId: parked.visitSourceId,
    })
    .onConflictDoUpdate({
      target: [parkedSourceConsultationTable.tenantId, parkedSourceConsultationTable.sourceId],
      set: {
        parkedOn: new Date(),
        message: parked.message,
        sourceHash: stamp.sourceHash,
        sourceVersion: stamp.sourceVersion,
        visitSourceId: parked.visitSourceId,
      },
      setWhere: sql`${parkedSourceConsultationTable.sourceVersion} < ${stamp.sourceVersion}
        or (${parkedSourceConsultationTable.sourceVersion} = ${stamp.sourceVersion}
          and ${parkedSourceConsultationTable.sourceHash} <> ${stamp.sourceHash})`,
    });
}

/** The parked Source Consultations waiting for a Source Visit, in the order they were parked. */
async function findParkedConsultationsForVisit(
  tenantId: string,
  visitSourceId: number
): Promise<Array<{ sourceId: number; message: unknown }>> {
  return db
    .select({
      sourceId: parkedSourceConsultationTable.sourceId,
      message: parkedSourceConsultationTable.message,
    })
    .from(parkedSourceConsultationTable)
    .where(
      and(
        eq(parkedSourceConsultationTable.tenantId, tenantId),
        eq(parkedSourceConsultationTable.visitSourceId, visitSourceId)
      )
    )
    .orderBy(asc(parkedSourceConsultationTable.id));
}

/**
 * The Source Visits of a Patient's live Visits that have consultations parked for them. Read
 * from the Visits the EMR holds, not from what one delivery released, so a release that failed
 * after its Visit left parking is found again when the Patient is delivered again.
 */
async function findParkedVisitSourceIdsForPatient(
  tenantId: string,
  patientId: number
): Promise<number[]> {
  const rows = await db
    .selectDistinct({ visitSourceId: parkedSourceConsultationTable.visitSourceId })
    .from(parkedSourceConsultationTable)
    .innerJoin(
      visitTable,
      and(
        eq(visitTable.tenantId, tenantId),
        eq(visitTable.sourceId, parkedSourceConsultationTable.visitSourceId)
      )
    )
    .where(
      and(
        eq(parkedSourceConsultationTable.tenantId, tenantId),
        eq(visitTable.patientId, patientId),
        eq(visitTable.isDeleted, false)
      )
    )
    .orderBy(asc(parkedSourceConsultationTable.visitSourceId));

  return rows.map((row) => row.visitSourceId);
}

/**
 * Removes the parked versions of a Source Consultation that a settled message makes obsolete:
 * older ones, and the same version with the same content. A parked correction (same version,
 * other content) still waits for its Visit, unless the message was a removal, which no
 * same-version upsert can undo. Parked rows are transient sync state, so this is a hard delete
 * (ADR 0012's named exception).
 */
async function deleteParkedConsultation(
  tenantId: string,
  stamp: SourceStamp,
  removal: boolean
): Promise<void> {
  const sameVersion = eq(parkedSourceConsultationTable.sourceVersion, stamp.sourceVersion);

  await db
    .delete(parkedSourceConsultationTable)
    .where(
      and(
        eq(parkedSourceConsultationTable.tenantId, tenantId),
        eq(parkedSourceConsultationTable.sourceId, stamp.sourceId),
        or(
          lt(parkedSourceConsultationTable.sourceVersion, stamp.sourceVersion),
          removal
            ? sameVersion
            : and(sameVersion, eq(parkedSourceConsultationTable.sourceHash, stamp.sourceHash))
        )
      )
    );
}

export const consultationSyncRepository = {
  parkConsultation,
  findVisitBySourceId,
  findDiagnosisCodeIds,
  findNoteTypeIdsByCode,
  writeSyncedConsultation,
  deleteSyncedConsultation,
  deleteParkedConsultation,
  recordConsultationRemoval,
  findAyurvedaDiagnosisCodeIds,
  findOtherVisitDiagnoses,
  findConsultationNoteBySourceId,
  findParkedConsultationsForVisit,
  findParkedVisitSourceIdsForPatient,
};
