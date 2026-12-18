import { beforeEach, describe, expect, it, vi } from 'vitest';

import { sourceSyncRepository } from '../../source-sync/repository/source-sync-repository';
import { consultationSyncRepository } from '../repository/consultation-sync-repository';
import type {
  ConsultationVisit,
  SyncedConsultationNote,
} from '../schemas/consultation-sync-schema';
import {
  validateConsultationSync,
  validateReleaseParkedConsultations,
  validateReleasePatientParkedConsultations,
} from './consultation-sync-validator';

vi.mock('../../source-sync/repository/source-sync-repository', () => ({
  sourceSyncRepository: { findRemoval: vi.fn(), recordRemoval: vi.fn() },
}));

vi.mock('../repository/consultation-sync-repository', () => ({
  consultationSyncRepository: {
    findVisitBySourceId: vi.fn(),
    findDiagnosisCodeIds: vi.fn(),
    findNoteTypeIdsByCode: vi.fn(),
    findAyurvedaDiagnosisCodeIds: vi.fn(),
    findOtherVisitDiagnoses: vi.fn(),
    findConsultationNoteBySourceId: vi.fn(),
  },
}));

const repo = vi.mocked(consultationSyncRepository);
const sourceSync = vi.mocked(sourceSyncRepository);
// Asia/Dubai is UTC+4 with no daylight saving.
const context = { tenantId: 'tenant-1', timeZone: 'Asia/Dubai' };
const NOW = new Date('2026-11-24T12:00:00.000Z');
const HASH = 'a'.repeat(64);
const OTHER_HASH = 'b'.repeat(64);
const STAMP = { sourceId: 14988, sourceVersion: 48213, sourceHash: HASH };

function message(data: Record<string, unknown> = {}, overrides: Record<string, unknown> = {}) {
  return {
    sourceId: 14988,
    sourceVersion: 48213,
    hash: HASH,
    operation: 'upsert',
    mergedIntoSourceId: null,
    data: {
      visitSourceId: 15074,
      patientSourceId: 9001,
      mrn: 'TCMTEST-01',
      impression: 'Lumbar strain.',
      plan: 'Rest, physiotherapy.',
      visitEndedAt: '2026-11-24T10:30:00',
      assessmentCompletedAt: '2026-11-24T09:00:00',
      endedAt: '2026-11-24T10:30:00',
      vitalSigns: [{ setId: 1, takenAt: '2026-11-24T09:00:00', name: 'Pulse', value: '78' }],
      procedureNotes: [{ id: 1, text: 'Abhyanga done' }],
      endVisit: { hasSignature: true },
      ...data,
    },
    ...overrides,
  };
}

function visit(overrides: Partial<ConsultationVisit> = {}): ConsultationVisit {
  return {
    id: 55,
    patientId: 7,
    patientMrn: 'TCMTEST-01',
    checkedInAt: new Date('2026-11-24T04:45:00.000Z'),
    doctorUserId: 'user-doctor',
    patientSourceId: 9001,
    ...overrides,
  };
}

function existingNote(overrides: Partial<SyncedConsultationNote> = {}): SyncedConsultationNote {
  return { id: 301, isDeleted: false, sourceVersion: 48212, sourceHash: OTHER_HASH, ...overrides };
}

beforeEach(() => {
  vi.resetAllMocks();
  repo.findConsultationNoteBySourceId.mockResolvedValue(undefined);
  repo.findVisitBySourceId.mockResolvedValue(visit());
  repo.findNoteTypeIdsByCode.mockResolvedValue(
    new Map([
      ['CONS', 11],
      ['PROG', 12],
    ])
  );
  repo.findDiagnosisCodeIds.mockResolvedValue(new Map());
  repo.findAyurvedaDiagnosisCodeIds.mockResolvedValue(new Map());
  repo.findOtherVisitDiagnoses.mockResolvedValue([]);
  sourceSync.findRemoval.mockResolvedValue(undefined);
});

async function writeValues(payload: unknown) {
  const result = await validateConsultationSync(payload, context, NOW);

  if (!result.success || result.data.action !== 'write') {
    throw new Error(`expected a write, got ${JSON.stringify(result)}`);
  }

  return result.data.values;
}

describe('validateConsultationSync', () => {
  it('should refuse an invalid message with 400 and read nothing', async () => {
    const result = await validateConsultationSync(message({ visitSourceId: 'x' }), context, NOW);

    expect(result).toEqual({
      success: false,
      errors: ['visitSourceId must be a positive integer.'],
      status: 400,
    });
    expect(repo.findConsultationNoteBySourceId).not.toHaveBeenCalled();
    expect(repo.findVisitBySourceId).not.toHaveBeenCalled();
  });

  it('should plan a write under the Visit for a new consultation', async () => {
    const result = await validateConsultationSync(message(), context, NOW);

    expect(result).toEqual({
      success: true,
      data: expect.objectContaining({ action: 'write', tenantId: 'tenant-1', stamp: STAMP }),
    });
    expect(repo.findVisitBySourceId).toHaveBeenCalledWith('tenant-1', 15074);
  });

  it('should author every row as the Visit Doctor and sign at visitEndedAt', async () => {
    const values = await writeValues(message());
    const signedAt = new Date('2026-11-24T06:30:00.000Z');

    expect(values).toMatchObject({ visitId: 55, patientId: 7, authorUserId: 'user-doctor' });
    expect(values.consultationNote).toMatchObject({
      noteTypeId: 11,
      status: 'signed',
      signedAt,
      assessment: '**Impression:**\n\nLumbar strain.',
      plan: '**Plan:**\n\nRest, physiotherapy.',
    });
    expect(values.progressNotes).toEqual([
      {
        noteTypeId: 12,
        status: 'signed',
        signedAt,
        subjective: 'Abhyanga done',
        objective: null,
        assessment: null,
        plan: null,
      },
    ]);
    expect(values.vitalSigns).toEqual([expect.objectContaining({ pulseBpm: 78 })]);
  });

  it('should fall back to assessmentCompletedAt, then endedAt, then now for the signing time', async () => {
    const byAssessment = await writeValues(message({ visitEndedAt: null }));
    const byEnd = await writeValues(
      message({ visitEndedAt: null, assessmentCompletedAt: null, endedAt: '2026-11-24T11:00:00' })
    );
    const byNow = await writeValues(
      message({ visitEndedAt: null, assessmentCompletedAt: null, endedAt: null })
    );

    expect(byAssessment.consultationNote.signedAt).toEqual(new Date('2026-11-24T05:00:00.000Z'));
    expect(byEnd.consultationNote.signedAt).toEqual(new Date('2026-11-24T07:00:00.000Z'));
    expect(byNow.consultationNote.signedAt).toEqual(NOW);
  });

  it('should keep the notes as drafts without a signature', async () => {
    const values = await writeValues(message({ endVisit: { hasSignature: false } }));

    expect(values.consultationNote).toMatchObject({ status: 'draft', signedAt: null });
    expect(values.progressNotes[0]).toMatchObject({ status: 'draft', signedAt: null });
  });

  it('should take vital signs with no time at the Visit check-in time', async () => {
    const values = await writeValues(message({ vitalSigns: [{ name: 'Pulse', value: '78' }] }));

    expect(values.vitalSigns[0].recordedAt).toEqual(visit().checkedInAt);
  });

  it('should skip a message no newer than the note holds', async () => {
    repo.findConsultationNoteBySourceId.mockResolvedValue(
      existingNote({ sourceVersion: 48213, sourceHash: HASH })
    );

    expect(await validateConsultationSync(message(), context, NOW)).toEqual({
      success: true,
      data: { action: 'skip', reason: 'stale', tenantId: 'tenant-1', stamp: STAMP, noteId: 301 },
    });
    expect(repo.findVisitBySourceId).not.toHaveBeenCalled();
  });

  it('should plan a write for a same-version correction', async () => {
    repo.findConsultationNoteBySourceId.mockResolvedValue(
      existingNote({ sourceVersion: 48213, sourceHash: OTHER_HASH })
    );

    const result = await validateConsultationSync(message(), context, NOW);

    expect(result.success && result.data.action).toBe('write');
  });

  it('should plan a removal of a stored consultation', async () => {
    repo.findConsultationNoteBySourceId.mockResolvedValue(existingNote());

    expect(
      await validateConsultationSync(
        { sourceId: 14988, sourceVersion: 48213, hash: HASH, operation: 'removed' },
        context,
        NOW
      )
    ).toEqual({
      success: true,
      data: { action: 'remove', tenantId: 'tenant-1', stamp: STAMP, noteId: 301 },
    });
  });

  it('should record the removal of a consultation the EMR never stored', async () => {
    expect(
      await validateConsultationSync(
        {
          sourceId: 14988,
          sourceVersion: 48213,
          hash: HASH,
          operation: 'merged',
          mergedIntoSourceId: 14990,
        },
        context,
        NOW
      )
    ).toEqual({
      success: true,
      data: { action: 'record-removal', tenantId: 'tenant-1', stamp: STAMP },
    });
  });

  it('should skip an upsert no newer than a recorded removal', async () => {
    sourceSync.findRemoval.mockResolvedValue({ sourceVersion: 48213, sourceHash: OTHER_HASH });

    const result = await validateConsultationSync(message(), context, NOW);

    expect(result).toEqual({
      success: true,
      data: { action: 'skip', reason: 'stale', tenantId: 'tenant-1', stamp: STAMP },
    });
    expect(sourceSync.findRemoval).toHaveBeenCalledWith('tenant-1', 'consultation', 14988);
    expect(repo.findVisitBySourceId).not.toHaveBeenCalled();
  });

  it('should park a consultation whose Visit has not arrived', async () => {
    repo.findVisitBySourceId.mockResolvedValue(undefined);

    const result = await validateConsultationSync(message(), context, NOW);

    expect(result).toEqual({
      success: true,
      data: {
        action: 'park',
        tenantId: 'tenant-1',
        parked: expect.objectContaining({ stamp: STAMP, visitSourceId: 15074 }),
      },
    });
    expect(repo.findNoteTypeIdsByCode).not.toHaveBeenCalled();
  });

  it('should refuse a consultation for another Patient than its Visit', async () => {
    repo.findVisitBySourceId.mockResolvedValue(visit({ patientSourceId: 1234 }));

    expect(await validateConsultationSync(message(), context, NOW)).toEqual({
      success: false,
      errors: [
        'Source Consultation 14988 names Patient 9001, but Source Visit 15074 belongs to another Patient.',
      ],
      status: 422,
    });
  });

  it('should match a Patient Patient Sync never linked by MRN', async () => {
    repo.findVisitBySourceId.mockResolvedValue(
      visit({ patientSourceId: null, patientMrn: 'tcmtest-01' })
    );

    const result = await validateConsultationSync(message(), context, NOW);

    expect(result.success && result.data.action).toBe('write');
  });

  it('should refuse a consultation whose Visit has no Doctor', async () => {
    repo.findVisitBySourceId.mockResolvedValue(visit({ doctorUserId: null }));

    expect(await validateConsultationSync(message(), context, NOW)).toEqual({
      success: false,
      errors: [
        'Source Consultation 14988 cannot be stored: the Visit for Source Visit 15074 has no Doctor.',
      ],
      status: 422,
    });
  });

  it('should refuse a consultation when the Tenant lacks a note type', async () => {
    repo.findNoteTypeIdsByCode.mockResolvedValue(new Map([['CONS', 11]]));

    expect(await validateConsultationSync(message(), context, NOW)).toEqual({
      success: false,
      errors: ['The Tenant has no PROG Clinical Note Type.'],
      status: 422,
    });
  });

  it('should map diagnoses to ICD-10-CM first, then Ayurveda, keeping unknown ones in the assessment', async () => {
    repo.findDiagnosisCodeIds.mockResolvedValue(new Map([['m54.5', 21]]));
    repo.findAyurvedaDiagnosisCodeIds.mockResolvedValue(
      new Map([
        ['m54.5', 99],
        ['ay-12', 31],
      ])
    );

    const values = await writeValues(
      message({
        diagnoses: [
          { code: 'M54.5', description: 'Low back pain', narrative: 'Acute', isPrimary: true },
          { code: 'AY-12', description: 'Katigraha', narrative: null, isPrimary: false },
          { code: 'ZZ9', description: 'Not in any master', isPrimary: false },
        ],
      })
    );

    expect(values.diagnoses).toEqual([
      {
        codeSystem: 'ICD10CM',
        sortOrder: 1,
        notes: 'Acute',
        diagnosisType: 'PRINCIPAL',
        diagnosisCodeId: 21,
        ayurvedaDiagnosisCodeId: null,
      },
      {
        codeSystem: 'AYURVEDA',
        sortOrder: 2,
        notes: null,
        diagnosisType: 'SECONDARY',
        diagnosisCodeId: null,
        ayurvedaDiagnosisCodeId: 31,
      },
    ]);
    expect(values.consultationNote.assessment).toContain(
      '**Diagnoses not in the master:**\n\nZZ9 — Not in any master'
    );
    expect(repo.findDiagnosisCodeIds).toHaveBeenCalledWith('tenant-1', ['M54.5', 'AY-12', 'ZZ9']);
    expect(repo.findOtherVisitDiagnoses).toHaveBeenCalledWith('tenant-1', 55, 14988);
  });

  it('should make only the first primary diagnosis Principal in a code system', async () => {
    repo.findDiagnosisCodeIds.mockResolvedValue(
      new Map([
        ['m54.5', 21],
        ['m54.4', 22],
      ])
    );

    const values = await writeValues(
      message({
        diagnoses: [
          { code: 'M54.5', isPrimary: true },
          { code: 'M54.4', isPrimary: true },
        ],
      })
    );

    expect(values.diagnoses.map((diagnosis) => diagnosis.diagnosisType)).toEqual([
      'PRINCIPAL',
      'SECONDARY',
    ]);
  });

  it('should make a primary diagnosis Secondary when the Visit has a Principal it does not own', async () => {
    repo.findDiagnosisCodeIds.mockResolvedValue(new Map([['m54.5', 21]]));
    repo.findOtherVisitDiagnoses.mockResolvedValue([
      {
        codeSystem: 'ICD10CM',
        diagnosisType: 'PRINCIPAL',
        diagnosisCodeId: 99,
        ayurvedaDiagnosisCodeId: null,
      },
    ]);

    const values = await writeValues(message({ diagnoses: [{ code: 'M54.5', isPrimary: true }] }));

    expect(values.diagnoses[0].diagnosisType).toBe('SECONDARY');
  });

  it('should record entries naming one code once, Primary if any of them is', async () => {
    repo.findDiagnosisCodeIds.mockResolvedValue(new Map([['j45.909', 21]]));

    const values = await writeValues(
      message({
        diagnoses: [
          { code: 'J45.909', narrative: null, isPrimary: false },
          { code: 'j45.909', narrative: 'Mild', isPrimary: true },
        ],
      })
    );

    expect(values.diagnoses).toEqual([
      expect.objectContaining({ diagnosisCodeId: 21, notes: 'Mild', diagnosisType: 'PRINCIPAL' }),
    ]);
  });

  it('should not record a code the Visit already has from the EMR', async () => {
    repo.findDiagnosisCodeIds.mockResolvedValue(
      new Map([
        ['m54.5', 21],
        ['m54.4', 22],
      ])
    );
    repo.findOtherVisitDiagnoses.mockResolvedValue([
      {
        codeSystem: 'ICD10CM',
        diagnosisType: 'SECONDARY',
        diagnosisCodeId: 21,
        ayurvedaDiagnosisCodeId: null,
      },
    ]);

    const values = await writeValues(
      message({ diagnoses: [{ code: 'M54.5' }, { code: 'M54.4' }] })
    );

    expect(values.diagnoses).toEqual([
      expect.objectContaining({ diagnosisCodeId: 22, sortOrder: 1 }),
    ]);
  });

  it('should keep the narrative of a code the Visit already has in the Assessment', async () => {
    repo.findDiagnosisCodeIds.mockResolvedValue(new Map([['m54.5', 21]]));
    repo.findOtherVisitDiagnoses.mockResolvedValue([
      {
        codeSystem: 'ICD10CM',
        diagnosisType: 'PRINCIPAL',
        diagnosisCodeId: 21,
        ayurvedaDiagnosisCodeId: null,
      },
    ]);

    const values = await writeValues(
      message({
        diagnoses: [
          { code: 'M54.5', description: 'Low back pain', narrative: 'Since childhood' },
          { code: 'm54.5', narrative: 'Worse at night' },
          { code: 'M54.5' },
        ],
      })
    );

    expect(values.diagnoses).toEqual([]);
    expect(values.consultationNote.assessment).toContain(
      [
        '**Notes on diagnoses already on the Visit:**',
        '',
        'M54.5 — Low back pain — Since childhood',
        'm54.5 — Worse at night',
      ].join('\n')
    );
  });

  it('should write diagnoses past the Visit limit into the Assessment', async () => {
    const codes = Array.from({ length: 21 }, (_, index) => `C${index + 1}`);
    repo.findDiagnosisCodeIds.mockResolvedValue(
      new Map(codes.map((code, index) => [code.toLowerCase(), 100 + index]))
    );
    repo.findOtherVisitDiagnoses.mockResolvedValue([
      {
        codeSystem: 'AYURVEDA',
        diagnosisType: 'SECONDARY',
        diagnosisCodeId: null,
        ayurvedaDiagnosisCodeId: 7,
      },
    ]);

    const values = await writeValues(
      message({
        diagnoses: codes.map((code) => ({ code, description: `Diagnosis ${code}` })),
      })
    );

    expect(values.diagnoses).toHaveLength(19);
    expect(values.consultationNote.assessment).toContain(
      '**Diagnoses over the Visit limit:**\n\nC20 — Diagnosis C20\nC21 — Diagnosis C21'
    );
  });

  it('should keep the narrative of a diagnosis not in the master', async () => {
    const values = await writeValues(
      message({
        diagnoses: [
          { code: 'ZZ9', description: 'Not in any master', narrative: 'Since childhood' },
          { code: 'ZZ8', description: null, narrative: 'Only a narrative' },
        ],
      })
    );

    expect(values.consultationNote.assessment).toContain(
      '**Diagnoses not in the master:**\n\nZZ9 — Not in any master — Since childhood\nZZ8 — Only a narrative'
    );
  });

  it('should cut diagnosis notes to 500 characters', async () => {
    repo.findDiagnosisCodeIds.mockResolvedValue(new Map([['m54.5', 21]]));

    const values = await writeValues(
      message({ diagnoses: [{ code: 'M54.5', narrative: 'x'.repeat(600) }] })
    );

    expect(values.diagnoses[0].notes).toHaveLength(500);
  });
});

describe('validateReleaseParkedConsultations', () => {
  it('should accept a Source Visit id', () => {
    expect(validateReleaseParkedConsultations(15074)).toEqual({
      success: true,
      data: { visitSourceId: 15074 },
    });
  });

  it('should refuse anything else with 400', () => {
    expect(validateReleaseParkedConsultations('15074')).toEqual({
      success: false,
      errors: ['visitSourceId must be a positive integer.'],
      status: 400,
    });
  });
});

describe('validateReleasePatientParkedConsultations', () => {
  it('should accept a Patient id', () => {
    expect(validateReleasePatientParkedConsultations(80)).toEqual({
      success: true,
      data: { patientId: 80 },
    });
  });

  it('should refuse anything else with 400', () => {
    expect(validateReleasePatientParkedConsultations(-1)).toEqual({
      success: false,
      errors: ['patientId must be a positive integer.'],
      status: 400,
    });
  });
});
