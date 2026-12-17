import { and, asc, eq, inArray, isNotNull, isNull, lte, ne, or, sql } from 'drizzle-orm';

import { db } from '@/app/db';
import { ayurvedaDiagnosisCode as ayurvedaDiagnosisCodeTable } from '@/app/db/schema/ayurveda-diagnosis-code';
import { clinicalNote as clinicalNoteTable } from '@/app/db/schema/clinical-note';
import { clinicalNoteType as clinicalNoteTypeTable } from '@/app/db/schema/clinical-note-type';
import { diagnosisCode as diagnosisCodeTable } from '@/app/db/schema/diagnosis-code';
import { doctor as doctorTable } from '@/app/db/schema/doctor';
import { parkedSourceConsultation as parkedSourceConsultationTable } from '@/app/db/schema/parked-source-consultation';
import { patient as patientTable } from '@/app/db/schema/patient';
import { patientVitalSign as patientVitalSignTable } from '@/app/db/schema/patient-vital-sign';
import { visit as visitTable } from '@/app/db/schema/visit';
import { visitDiagnosis as visitDiagnosisTable } from '@/app/db/schema/visit-diagnosis';
import type { SourceStamp } from '../../source-sync/schemas/source-sync-schema';
import type {
  ConsultationVisit,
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
 * The code systems in which the Visit already has a Principal diagnosis that this Source
 * Consultation does not own: one entered in the EMR, or written by another consultation.
 */
async function findOtherPrincipalCodeSystems(
  tenantId: string,
  visitId: number,
  sourceConsultationId: number
): Promise<Array<'ICD10CM' | 'AYURVEDA'>> {
  const rows = await db
    .select({ codeSystem: visitDiagnosisTable.codeSystem })
    .from(visitDiagnosisTable)
    .where(
      and(
        eq(visitDiagnosisTable.tenantId, tenantId),
        eq(visitDiagnosisTable.visitId, visitId),
        eq(visitDiagnosisTable.isDeleted, false),
        eq(visitDiagnosisTable.diagnosisType, 'PRINCIPAL'),
        or(
          isNull(visitDiagnosisTable.sourceConsultationId),
          ne(visitDiagnosisTable.sourceConsultationId, sourceConsultationId)
        )
      )
    );

  return [...new Set(rows.map((row) => row.codeSystem))];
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
 * Writes a Source Consultation under its Visit in one transaction: its Consultation note,
 * created or updated by source id, then its Progress Notes, Vital Signs and Visit Diagnoses
 * replaced as a set. `stale` means a newer message already reached the note; nothing is written.
 */
async function writeSyncedConsultation(
  tenantId: string,
  stamp: SourceStamp,
  values: SyncedConsultationValues
): Promise<{ result: 'created' | 'updated' | 'stale'; noteId: number | null }> {
  return db.transaction(async (tx) => {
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
 * Removes a parked Source Consultation once a message at least as new reached its note. Parked
 * rows are transient sync state, so this is a hard delete (ADR 0012's named exception).
 */
async function deleteParkedConsultation(tenantId: string, stamp: SourceStamp): Promise<void> {
  await db
    .delete(parkedSourceConsultationTable)
    .where(
      and(
        eq(parkedSourceConsultationTable.tenantId, tenantId),
        eq(parkedSourceConsultationTable.sourceId, stamp.sourceId),
        lte(parkedSourceConsultationTable.sourceVersion, stamp.sourceVersion)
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
  findAyurvedaDiagnosisCodeIds,
  findOtherPrincipalCodeSystems,
  findConsultationNoteBySourceId,
  findParkedConsultationsForVisit,
};
