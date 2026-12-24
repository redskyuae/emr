import { randomUUID } from 'node:crypto';

import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { db } from '@/app/db';
import { getDatabaseError } from '@/app/api/lib/utils/db-errors';
import { organization, user } from '@/app/db/schema/auth';
import { ayurvedaDiagnosisCode as ayurvedaDiagnosisCodeTable } from '@/app/db/schema/ayurveda-diagnosis-code';
import { clinicalNote as clinicalNoteTable } from '@/app/db/schema/clinical-note';
import { clinicalNoteType as clinicalNoteTypeTable } from '@/app/db/schema/clinical-note-type';
import { diagnosisCode as diagnosisCodeTable } from '@/app/db/schema/diagnosis-code';
import { doctor as doctorTable } from '@/app/db/schema/doctor';
import { parkedSourceConsultation as parkedSourceConsultationTable } from '@/app/db/schema/parked-source-consultation';
import { patient as patientTable } from '@/app/db/schema/patient';
import { patientVitalSign as patientVitalSignTable } from '@/app/db/schema/patient-vital-sign';
import { specialty as specialtyTable } from '@/app/db/schema/specialty';
import { visit as visitTable } from '@/app/db/schema/visit';
import { visitDiagnosis as visitDiagnosisTable } from '@/app/db/schema/visit-diagnosis';
import { visitType as visitTypeTable } from '@/app/db/schema/visit-type';
import type { SourceStamp } from '../../source-sync/schemas/source-sync-schema';
import { visitDiagnosisRepository } from '../../visit-diagnosis/repository/visit-diagnosis-repository';
import type { SyncedConsultationValues } from '../schemas/consultation-sync-schema';
import { consultationSyncRepository } from './consultation-sync-repository';

const tenantA = 'tenant-a-test';
const tenantB = 'tenant-b-test';
const HASH_1 = '1'.repeat(64);
const HASH_2 = '2'.repeat(64);
const SOURCE_ID = 14988;

type Fixtures = {
  visitId: number;
  doctorId: number;
  patientId: number;
  doctorUserId: string;
  consultationTypeId: number;
  progressTypeId: number;
  diagnosisCodeId: number;
  ayurvedaCodeId: number;
};

async function createTenant(tenantId: string) {
  await db
    .insert(organization)
    .values({ id: tenantId, name: tenantId, slug: tenantId, createdAt: new Date() })
    .onConflictDoNothing();
}

async function createDoctor(tenantId: string) {
  const userId = randomUUID();
  await db.insert(user).values({ id: userId, name: 'Dr Anuraj', email: `${userId}@example.com` });
  const [specialty] = await db
    .insert(specialtyTable)
    .values({ name: `Ayurveda ${userId.slice(0, 6)}`, code: userId.slice(0, 6), tenantId })
    .returning({ id: specialtyTable.id });
  const [doctor] = await db
    .insert(doctorTable)
    .values({ tenantId, userId, specialtyId: specialty.id, registrationNumber: 'GA3674' })
    .returning({ id: doctorTable.id });

  return { doctorId: doctor.id, userId };
}

async function createPatient(tenantId: string, mrn: string, sourceId: number | null) {
  const [patient] = await db
    .insert(patientTable)
    .values({
      tenantId,
      mrn,
      sourceId,
      firstName: 'Asha',
      lastName: 'Rao',
      phone: '+971-501234567',
      registrationStatus: 'registered',
    })
    .returning({ id: patientTable.id });

  return patient.id;
}

async function createVisit(
  tenantId: string,
  values: {
    patientId: number;
    doctorId: number | null;
    sourceId: number;
    queueToken: number;
    isDeleted?: boolean;
  }
) {
  const [visitType] = await db
    .insert(visitTypeTable)
    .values({ tenantId, name: `OPD ${values.sourceId}`, code: `OPD${values.sourceId}` })
    .returning({ id: visitTypeTable.id });
  const [visit] = await db
    .insert(visitTable)
    .values({
      tenantId,
      visitNumber: `V-${values.sourceId}`,
      patientId: values.patientId,
      doctorId: values.doctorId,
      visitTypeId: visitType.id,
      visitDate: '2026-11-24',
      queueToken: values.queueToken,
      sourceId: values.sourceId,
      isDeleted: values.isDeleted ?? false,
      status: 'COMPLETED',
      checkedInAt: new Date('2026-11-24T04:45:00.000Z'),
    })
    .returning({ id: visitTable.id });

  return visit.id;
}

async function createNoteType(tenantId: string, name: string, code: string) {
  const [type] = await db
    .insert(clinicalNoteTypeTable)
    .values({ tenantId, name, code })
    .returning({ id: clinicalNoteTypeTable.id });

  return type.id;
}

async function createFixtures(tenantId: string): Promise<Fixtures> {
  await createTenant(tenantId);
  const { doctorId, userId } = await createDoctor(tenantId);
  const patientId = await createPatient(tenantId, 'TCMTEST-01', 9001);
  const [diagnosisCode] = await db
    .insert(diagnosisCodeTable)
    .values({ tenantId, code: 'M54.5', title: 'Low back pain' })
    .returning({ id: diagnosisCodeTable.id });
  const [ayurvedaCode] = await db
    .insert(ayurvedaDiagnosisCodeTable)
    .values({ tenantId, code: 'AY-12', name: 'Katigraha' })
    .returning({ id: ayurvedaDiagnosisCodeTable.id });

  return {
    doctorId,
    patientId,
    doctorUserId: userId,
    visitId: await createVisit(tenantId, { patientId, doctorId, sourceId: 15074, queueToken: 1 }),
    consultationTypeId: await createNoteType(tenantId, 'Consultation', 'CONS'),
    progressTypeId: await createNoteType(tenantId, 'Progress Note', 'PROG'),
    diagnosisCodeId: diagnosisCode.id,
    ayurvedaCodeId: ayurvedaCode.id,
  };
}

function stamp(sourceVersion: number, sourceHash = HASH_1, sourceId = SOURCE_ID): SourceStamp {
  return { sourceId, sourceVersion, sourceHash };
}

function values(
  fixtures: Fixtures,
  overrides: Partial<SyncedConsultationValues> = {}
): SyncedConsultationValues {
  const signing = { status: 'signed' as const, signedAt: new Date('2026-11-24T06:30:00.000Z') };

  return {
    visitId: fixtures.visitId,
    patientId: fixtures.patientId,
    authorUserId: fixtures.doctorUserId,
    consultationNote: {
      ...signing,
      noteTypeId: fixtures.consultationTypeId,
      subjective: '**Chief complaint:**\n\nLow back pain',
      objective: null,
      assessment: '**Impression:**\n\nLumbar strain.',
      plan: '**Plan:**\n\nRest, physiotherapy.',
    },
    progressNotes: [
      {
        ...signing,
        noteTypeId: fixtures.progressTypeId,
        subjective: 'Abhyanga done',
        objective: null,
        assessment: null,
        plan: null,
      },
    ],
    vitalSigns: [
      {
        bmi: null,
        spo2: 98,
        notes: null,
        heightCm: null,
        weightKg: null,
        systolic: 120,
        pulseBpm: 78,
        respRate: null,
        diastolic: 80,
        painScore: 7,
        recordedAt: new Date('2026-11-24T05:00:00.000Z'),
        temperatureC: null,
      },
    ],
    diagnoses: [
      {
        notes: 'Acute',
        sortOrder: 1,
        codeSystem: 'ICD10CM',
        diagnosisType: 'PRINCIPAL',
        diagnosisCodeId: fixtures.diagnosisCodeId,
        ayurvedaDiagnosisCodeId: null,
      },
    ],
    ...overrides,
  };
}

async function liveNotes(visitId: number) {
  return db
    .select()
    .from(clinicalNoteTable)
    .where(and(eq(clinicalNoteTable.visitId, visitId), eq(clinicalNoteTable.isDeleted, false)));
}

async function liveVitals(visitId: number) {
  return db
    .select()
    .from(patientVitalSignTable)
    .where(
      and(eq(patientVitalSignTable.visitId, visitId), eq(patientVitalSignTable.isDeleted, false))
    );
}

async function liveDiagnoses(visitId: number) {
  return db
    .select()
    .from(visitDiagnosisTable)
    .where(and(eq(visitDiagnosisTable.visitId, visitId), eq(visitDiagnosisTable.isDeleted, false)));
}

let fixtures: Fixtures;

beforeEach(async () => {
  fixtures = await createFixtures(tenantA);
});

describe('consultationSyncRepository lookups', () => {
  it('should find a live Visit by source id with its Patient and Doctor user, within the Tenant', async () => {
    const other = await createFixtures(tenantB);

    expect(await consultationSyncRepository.findVisitBySourceId(tenantA, 15074)).toEqual({
      id: fixtures.visitId,
      patientId: fixtures.patientId,
      patientMrn: 'TCMTEST-01',
      checkedInAt: new Date('2026-11-24T04:45:00.000Z'),
      doctorUserId: fixtures.doctorUserId,
      patientSourceId: 9001,
    });
    expect((await consultationSyncRepository.findVisitBySourceId(tenantB, 15074))?.id).toBe(
      other.visitId
    );
    expect(await consultationSyncRepository.findVisitBySourceId(tenantA, 99999)).toBeUndefined();
  });

  it('should not find a deleted Visit, and give no Doctor user for a Doctorless one', async () => {
    await createVisit(tenantA, {
      patientId: fixtures.patientId,
      doctorId: null,
      sourceId: 15080,
      queueToken: 2,
    });
    await createVisit(tenantA, {
      patientId: fixtures.patientId,
      doctorId: null,
      sourceId: 15081,
      queueToken: 3,
      isDeleted: true,
    });

    expect(
      (await consultationSyncRepository.findVisitBySourceId(tenantA, 15080))?.doctorUserId
    ).toBeNull();
    expect(await consultationSyncRepository.findVisitBySourceId(tenantA, 15081)).toBeUndefined();
  });

  it('should find note types by code case-insensitively within the Tenant', async () => {
    await createFixtures(tenantB);

    expect(
      await consultationSyncRepository.findNoteTypeIdsByCode(tenantA, ['cons', 'PROG'])
    ).toEqual(
      new Map([
        ['CONS', fixtures.consultationTypeId],
        ['PROG', fixtures.progressTypeId],
      ])
    );
  });

  it('should find live Diagnosis Codes by code case-insensitively within the Tenant', async () => {
    await createFixtures(tenantB);
    await db
      .insert(diagnosisCodeTable)
      .values({ tenantId: tenantA, code: 'J45', title: 'Asthma', isDeleted: true });

    expect(
      await consultationSyncRepository.findDiagnosisCodeIds(tenantA, ['m54.5', 'J45', 'ZZ9'])
    ).toEqual(new Map([['m54.5', fixtures.diagnosisCodeId]]));
    expect(
      await consultationSyncRepository.findAyurvedaDiagnosisCodeIds(tenantA, ['ay-12'])
    ).toEqual(new Map([['ay-12', fixtures.ayurvedaCodeId]]));
    expect(await consultationSyncRepository.findDiagnosisCodeIds(tenantA, [])).toEqual(new Map());
  });

  it('should find the live Visit Diagnoses the consultation does not own', async () => {
    await consultationSyncRepository.writeSyncedConsultation(tenantA, stamp(1), values(fixtures));

    expect(
      await consultationSyncRepository.findOtherVisitDiagnoses(tenantA, fixtures.visitId, SOURCE_ID)
    ).toEqual([]);
    expect(
      await consultationSyncRepository.findOtherVisitDiagnoses(tenantA, fixtures.visitId, 777)
    ).toEqual([
      {
        codeSystem: 'ICD10CM',
        diagnosisType: 'PRINCIPAL',
        diagnosisCodeId: fixtures.diagnosisCodeId,
        ayurvedaDiagnosisCodeId: null,
      },
    ]);
    expect(
      await consultationSyncRepository.findOtherVisitDiagnoses(tenantB, fixtures.visitId, 777)
    ).toEqual([]);
  });
});

describe('consultationSyncRepository writes', () => {
  it('should create the Consultation note and its Progress Notes, Vital Signs and diagnoses', async () => {
    const written = await consultationSyncRepository.writeSyncedConsultation(
      tenantA,
      stamp(1),
      values(fixtures)
    );

    expect(written).toEqual({ result: 'created', noteId: expect.any(Number) });

    const notes = await liveNotes(fixtures.visitId);
    const consultation = notes.find((note) => note.id === written.noteId);
    const progress = notes.find((note) => note.id !== written.noteId);

    expect(consultation).toMatchObject({
      tenantId: tenantA,
      patientId: fixtures.patientId,
      noteTypeId: fixtures.consultationTypeId,
      status: 'signed',
      authorUserId: fixtures.doctorUserId,
      recordedByUserId: fixtures.doctorUserId,
      sourceId: SOURCE_ID,
      sourceVersion: 1,
      sourceHash: HASH_1,
      sourceConsultationId: null,
    });
    expect(progress).toMatchObject({
      noteTypeId: fixtures.progressTypeId,
      subjective: 'Abhyanga done',
      sourceId: null,
      sourceConsultationId: SOURCE_ID,
    });
    expect(await liveVitals(fixtures.visitId)).toEqual([
      expect.objectContaining({ pulseBpm: 78, systolic: 120, sourceConsultationId: SOURCE_ID }),
    ]);
    expect(await liveDiagnoses(fixtures.visitId)).toEqual([
      expect.objectContaining({ diagnosisType: 'PRINCIPAL', sourceConsultationId: SOURCE_ID }),
    ]);
  });

  it('should replace its own rows on a newer message and leave rows entered in the EMR alone', async () => {
    const first = await consultationSyncRepository.writeSyncedConsultation(
      tenantA,
      stamp(1),
      values(fixtures)
    );
    await db.insert(patientVitalSignTable).values({
      tenantId: tenantA,
      patientId: fixtures.patientId,
      visitId: fixtures.visitId,
      pulseBpm: 90,
      recordedByUserId: fixtures.doctorUserId,
    });

    const second = await consultationSyncRepository.writeSyncedConsultation(
      tenantA,
      stamp(2, HASH_2),
      values(fixtures, {
        progressNotes: [],
        vitalSigns: [{ ...values(fixtures).vitalSigns[0], pulseBpm: 72 }],
      })
    );

    expect(second).toEqual({ result: 'updated', noteId: first.noteId });
    expect((await liveNotes(fixtures.visitId)).map((note) => note.id)).toEqual([first.noteId]);
    expect((await liveVitals(fixtures.visitId)).map((vital) => vital.pulseBpm).sort()).toEqual([
      72, 90,
    ]);
    expect(await liveDiagnoses(fixtures.visitId)).toHaveLength(1);
  });

  it('should write nothing for a message no newer than the note holds', async () => {
    await consultationSyncRepository.writeSyncedConsultation(tenantA, stamp(2), values(fixtures));

    const older = await consultationSyncRepository.writeSyncedConsultation(
      tenantA,
      stamp(1, HASH_2),
      values(fixtures, { vitalSigns: [] })
    );
    const repeat = await consultationSyncRepository.writeSyncedConsultation(
      tenantA,
      stamp(2),
      values(fixtures, { vitalSigns: [] })
    );

    expect(older).toEqual({ result: 'stale', noteId: null });
    expect(repeat).toEqual({ result: 'stale', noteId: null });
    expect(await liveVitals(fixtures.visitId)).toHaveLength(1);
  });

  it('should keep one consultation per Tenant from touching another Tenant', async () => {
    const other = await createFixtures(tenantB);
    await consultationSyncRepository.writeSyncedConsultation(tenantA, stamp(1), values(fixtures));
    await consultationSyncRepository.writeSyncedConsultation(tenantB, stamp(1), values(other));

    await consultationSyncRepository.writeSyncedConsultation(
      tenantA,
      stamp(2, HASH_2),
      values(fixtures, { vitalSigns: [], progressNotes: [], diagnoses: [] })
    );

    expect(await liveVitals(other.visitId)).toHaveLength(1);
    expect(await liveNotes(other.visitId)).toHaveLength(2);
  });

  it('should remove the note and everything it wrote, and restore it on a newer upsert', async () => {
    const created = await consultationSyncRepository.writeSyncedConsultation(
      tenantA,
      stamp(1),
      values(fixtures)
    );

    expect(
      await consultationSyncRepository.deleteSyncedConsultation(tenantA, created.noteId!, stamp(2))
    ).toBe(true);
    expect(await liveNotes(fixtures.visitId)).toEqual([]);
    expect(await liveVitals(fixtures.visitId)).toEqual([]);
    expect(await liveDiagnoses(fixtures.visitId)).toEqual([]);
    expect(
      await consultationSyncRepository.deleteSyncedConsultation(tenantA, created.noteId!, stamp(2))
    ).toBe(false);

    const sameVersion = await consultationSyncRepository.writeSyncedConsultation(
      tenantA,
      stamp(2, HASH_2),
      values(fixtures)
    );
    const restored = await consultationSyncRepository.writeSyncedConsultation(
      tenantA,
      stamp(3),
      values(fixtures)
    );

    expect(sameVersion.result).toBe('stale');
    expect(restored).toEqual({ result: 'updated', noteId: created.noteId });
    expect(await liveNotes(fixtures.visitId)).toHaveLength(2);
  });

  it('should record the removal of a consultation the EMR holds no note for', async () => {
    expect(await consultationSyncRepository.recordConsultationRemoval(tenantA, stamp(5))).toEqual({
      removed: true,
      noteId: null,
    });
    expect(await consultationSyncRepository.recordConsultationRemoval(tenantA, stamp(5))).toEqual({
      removed: false,
      noteId: null,
    });

    const older = await consultationSyncRepository.writeSyncedConsultation(
      tenantA,
      stamp(4),
      values(fixtures)
    );
    const sameVersion = await consultationSyncRepository.writeSyncedConsultation(
      tenantA,
      stamp(5, HASH_2),
      values(fixtures)
    );

    expect(older).toEqual({ result: 'stale', noteId: null });
    expect(sameVersion).toEqual({ result: 'stale', noteId: null });
    expect(await liveNotes(fixtures.visitId)).toEqual([]);

    const newer = await consultationSyncRepository.writeSyncedConsultation(
      tenantA,
      stamp(6),
      values(fixtures)
    );

    expect(newer.result).toBe('created');
    expect(await liveNotes(fixtures.visitId)).toHaveLength(2);
  });

  it('should remove a note written after the removal was validated', async () => {
    const created = await consultationSyncRepository.writeSyncedConsultation(
      tenantA,
      stamp(4),
      values(fixtures)
    );

    expect(await consultationSyncRepository.recordConsultationRemoval(tenantA, stamp(5))).toEqual({
      removed: true,
      noteId: created.noteId,
    });
    expect(await liveNotes(fixtures.visitId)).toEqual([]);
    expect(await liveDiagnoses(fixtures.visitId)).toEqual([]);
  });

  it('should keep a removal of one Tenant from blocking another', async () => {
    await consultationSyncRepository.recordConsultationRemoval(tenantB, stamp(5));

    expect(
      (
        await consultationSyncRepository.writeSyncedConsultation(
          tenantA,
          stamp(4),
          values(fixtures)
        )
      ).result
    ).toBe('created');
  });

  it('should write no diagnoses that no longer fit beside those another consultation wrote', async () => {
    const otherSource = SOURCE_ID + 1;
    await consultationSyncRepository.writeSyncedConsultation(
      tenantA,
      stamp(1, HASH_1, otherSource),
      values(fixtures)
    );

    // Validated before the other consultation wrote M54.5: the same code is now on the Visit.
    expect(
      await consultationSyncRepository.writeSyncedConsultation(tenantA, stamp(1), values(fixtures))
    ).toEqual({ result: 'diagnoses-changed', noteId: null });

    // Twenty diagnoses beside the other's one would pass the Visit editor's limit.
    const tooMany = Array.from({ length: 20 }, (_, index) => ({
      notes: null,
      sortOrder: index + 1,
      codeSystem: 'AYURVEDA' as const,
      diagnosisType: 'SECONDARY' as const,
      diagnosisCodeId: null,
      ayurvedaDiagnosisCodeId: fixtures.ayurvedaCodeId + index,
    }));
    expect(
      await consultationSyncRepository.writeSyncedConsultation(
        tenantA,
        stamp(1),
        values(fixtures, { diagnoses: tooMany })
      )
    ).toEqual({ result: 'diagnoses-changed', noteId: null });
    expect(await liveNotes(fixtures.visitId)).toHaveLength(2);
    expect(await liveDiagnoses(fixtures.visitId)).toHaveLength(1);
  });

  it('should write nothing when the Visit was corrected after the consultation was validated', async () => {
    const validated = values(fixtures, { diagnoses: [] });
    const write = () =>
      consultationSyncRepository.writeSyncedConsultation(tenantA, stamp(1), validated);
    const correctVisit = (correction: Partial<typeof visitTable.$inferInsert>) =>
      db.update(visitTable).set(correction).where(eq(visitTable.id, fixtures.visitId));
    const refused = { result: 'visit-changed', noteId: null };

    await correctVisit({ patientId: await createPatient(tenantA, 'TCMTEST-02', 9002) });
    expect(await write()).toEqual(refused);

    await correctVisit({ patientId: fixtures.patientId, doctorId: null });
    expect(await write()).toEqual(refused);

    await correctVisit({ doctorId: fixtures.doctorId, isDeleted: true });
    expect(await write()).toEqual(refused);
    expect(await liveNotes(fixtures.visitId)).toEqual([]);

    await correctVisit({ isDeleted: false });
    expect((await write()).result).toBe('created');
  });

  it('should wait for a Visit correction under way, and then see it', async () => {
    const otherPatientId = await createPatient(tenantA, 'TCMTEST-02', 9002);
    let write: ReturnType<typeof consultationSyncRepository.writeSyncedConsultation> | undefined;

    await db.transaction(async (tx) => {
      await tx
        .update(visitTable)
        .set({ patientId: otherPatientId })
        .where(eq(visitTable.id, fixtures.visitId));
      write = consultationSyncRepository.writeSyncedConsultation(
        tenantA,
        stamp(1),
        values(fixtures, { diagnoses: [] })
      );
      // Long enough for the write to reach the Visit before the correction commits.
      await new Promise((resolve) => setTimeout(resolve, 1500));
    });

    expect(await write).toEqual({ result: 'visit-changed', noteId: null });
    expect(await liveNotes(fixtures.visitId)).toEqual([]);
  });

  it('should still correct and remove its diagnoses after the Visit editor saved the list', async () => {
    await consultationSyncRepository.writeSyncedConsultation(tenantA, stamp(1), values(fixtures));
    const ownDiagnosis = {
      notes: 'Acute',
      codeSystem: 'ICD10CM' as const,
      diagnosisType: 'PRINCIPAL' as const,
      diagnosisCodeId: fixtures.diagnosisCodeId,
      ayurvedaDiagnosisCodeId: null,
    };
    const added = {
      notes: null,
      codeSystem: 'AYURVEDA' as const,
      diagnosisType: 'PRINCIPAL' as const,
      diagnosisCodeId: null,
      ayurvedaDiagnosisCodeId: fixtures.ayurvedaCodeId,
    };
    await visitDiagnosisRepository.replaceVisitDiagnoses(tenantA, fixtures.visitId, [
      ownDiagnosis,
      added,
    ]);

    const corrected = await consultationSyncRepository.writeSyncedConsultation(
      tenantA,
      stamp(2, HASH_2),
      values(fixtures, { diagnoses: [{ ...ownDiagnosis, notes: 'Chronic', sortOrder: 1 }] })
    );
    const afterUpdate = await liveDiagnoses(fixtures.visitId);

    expect(corrected.result).toBe('updated');
    expect(afterUpdate).toHaveLength(2);
    expect(afterUpdate).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ notes: 'Chronic', sourceConsultationId: SOURCE_ID }),
        expect.objectContaining({ codeSystem: 'AYURVEDA', sourceConsultationId: null }),
      ])
    );

    await visitDiagnosisRepository.replaceVisitDiagnoses(tenantA, fixtures.visitId, [
      { ...ownDiagnosis, notes: 'Chronic' },
      added,
    ]);
    await consultationSyncRepository.deleteSyncedConsultation(
      tenantA,
      corrected.noteId!,
      stamp(3, HASH_2)
    );

    expect(await liveDiagnoses(fixtures.visitId)).toEqual([
      expect.objectContaining({ codeSystem: 'AYURVEDA', sourceConsultationId: null }),
    ]);
  });

  it('should refuse a second Consultation note for the same source id, deleted or not', async () => {
    await consultationSyncRepository.writeSyncedConsultation(tenantA, stamp(1), values(fixtures));
    await db
      .update(clinicalNoteTable)
      .set({ isDeleted: true })
      .where(eq(clinicalNoteTable.sourceId, SOURCE_ID));

    const duplicate = db.insert(clinicalNoteTable).values({
      tenantId: tenantA,
      patientId: fixtures.patientId,
      noteTypeId: fixtures.consultationTypeId,
      authorUserId: fixtures.doctorUserId,
      recordedByUserId: fixtures.doctorUserId,
      sourceId: SOURCE_ID,
    });

    const error = await duplicate.then(
      () => null,
      (caught: unknown) => caught
    );
    expect(getDatabaseError(error)).toMatchObject({
      code: '23505',
      constraint: 'clinical_note_tenant_source_idx',
    });
  });
});

describe('consultationSyncRepository parking', () => {
  const parked = (sourceVersion: number, sourceHash = HASH_1) => ({
    stamp: stamp(sourceVersion, sourceHash),
    message: { version: sourceVersion },
    visitSourceId: 15090,
  });

  async function readParked() {
    return db.select().from(parkedSourceConsultationTable);
  }

  it('should park a consultation and find it by its Source Visit within the Tenant', async () => {
    await consultationSyncRepository.parkConsultation(tenantA, parked(1));

    expect(
      await consultationSyncRepository.findParkedConsultationsForVisit(tenantA, 15090)
    ).toEqual([{ sourceId: SOURCE_ID, message: { version: 1 } }]);
    expect(
      await consultationSyncRepository.findParkedConsultationsForVisit(tenantB, 15090)
    ).toEqual([]);
  });

  it('should replace a parked version only with a newer one', async () => {
    await consultationSyncRepository.parkConsultation(tenantA, parked(2));
    await consultationSyncRepository.parkConsultation(tenantA, parked(1, HASH_2));
    expect((await readParked()).map((row) => row.sourceVersion)).toEqual([2]);

    await consultationSyncRepository.parkConsultation(tenantA, parked(3));
    expect((await readParked()).map((row) => row.sourceVersion)).toEqual([3]);
  });

  it('should delete a parked version only once a message at least as new settled it', async () => {
    await consultationSyncRepository.parkConsultation(tenantA, parked(3));

    await consultationSyncRepository.deleteParkedConsultation(tenantA, stamp(2), false);
    expect(await readParked()).toHaveLength(1);

    await consultationSyncRepository.deleteParkedConsultation(tenantA, stamp(3), false);
    expect(await readParked()).toEqual([]);
  });

  it("should find the Source Visits of a Patient's live Visits with parked consultations", async () => {
    const other = await createFixtures(tenantB);
    await createVisit(tenantA, {
      patientId: fixtures.patientId,
      doctorId: null,
      sourceId: 15091,
      queueToken: 2,
      isDeleted: true,
    });
    await consultationSyncRepository.parkConsultation(tenantA, {
      ...parked(1),
      visitSourceId: 15074,
    });
    await consultationSyncRepository.parkConsultation(tenantA, {
      ...parked(1),
      stamp: stamp(1, HASH_1, 14989),
      visitSourceId: 15091,
    });
    await consultationSyncRepository.parkConsultation(tenantA, {
      ...parked(1),
      stamp: stamp(1, HASH_1, 14990),
      visitSourceId: 15099,
    });
    await consultationSyncRepository.parkConsultation(tenantB, {
      ...parked(1),
      visitSourceId: 15074,
    });

    expect(
      await consultationSyncRepository.findParkedVisitSourceIdsForPatient(
        tenantA,
        fixtures.patientId
      )
    ).toEqual([15074]);
    expect(
      await consultationSyncRepository.findParkedVisitSourceIdsForPatient(tenantA, other.patientId)
    ).toEqual([]);
  });

  it('should keep a parked same-version correction unless a removal settled it', async () => {
    await consultationSyncRepository.parkConsultation(tenantA, parked(3, HASH_2));

    await consultationSyncRepository.deleteParkedConsultation(tenantA, stamp(3), false);
    expect(await readParked()).toHaveLength(1);

    await consultationSyncRepository.deleteParkedConsultation(tenantA, stamp(3), true);
    expect(await readParked()).toEqual([]);
  });
});
