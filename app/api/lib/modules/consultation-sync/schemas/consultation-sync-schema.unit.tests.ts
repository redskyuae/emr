import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { formatValidationErrors } from '@/app/api/lib/utils/utils';
import { consultationSyncMessageSchema } from './consultation-sync-schema';

const HASH = 'A'.repeat(64);

function message(data: Record<string, unknown> = {}, overrides: Record<string, unknown> = {}) {
  return {
    sourceId: 14988,
    sourceVersion: 48213,
    hash: HASH,
    operation: 'upsert',
    mergedIntoSourceId: null,
    data: { visitSourceId: 15074, patientSourceId: 9001, mrn: 'TCMTEST-01', ...data },
    ...overrides,
  };
}

function errorsOf(payload: unknown) {
  const result = consultationSyncMessageSchema.safeParse(payload);
  return result.success ? [] : formatValidationErrors(result.error);
}

function dataOf(payload: unknown) {
  const result = consultationSyncMessageSchema.parse(payload);

  if (result.operation !== 'upsert') {
    throw new Error('expected an upsert');
  }

  return result.data;
}

describe('consultationSyncMessageSchema', () => {
  it('should accept a minimal upsert and read missing lists as empty', () => {
    const data = dataOf(message());

    expect(data).toMatchObject({
      visitSourceId: 15074,
      patientSourceId: 9001,
      mrn: 'TCMTEST-01',
      vitalSigns: [],
      painAssessments: [],
      illnesses: [],
      diagnoses: [],
      procedureNotes: [],
      reviewOfSystems: null,
      physicalExam: null,
      endVisit: null,
      pfsh: null,
    });
  });

  it('should accept the documented contract, docs/source-sync-consultation-included.json', () => {
    const contract = JSON.parse(
      readFileSync(join(process.cwd(), 'docs/source-sync-consultation-included.json'), 'utf8')
    );

    expect(errorsOf(contract)).toEqual([]);
    expect(dataOf(contract).procedureNotes).toEqual([{ text: 'text' }]);
  });

  it('should lower-case the hash', () => {
    expect(consultationSyncMessageSchema.parse(message()).hash).toBe('a'.repeat(64));
  });

  it('should require visitSourceId and patientSourceId', () => {
    const errors = errorsOf(message({ visitSourceId: undefined, patientSourceId: 'x' }));

    expect(errors).toContain('visitSourceId must be a positive integer.');
    expect(errors).toContain('patientSourceId must be a positive integer.');
  });

  it('should refuse a sourceId sent as text', () => {
    expect(errorsOf(message({}, { sourceId: '14988' }))).toContain(
      'sourceId must be a positive integer.'
    );
  });

  it('should drop fields the EMR does not store', () => {
    const data = dataOf(
      message({
        emCode: '99213',
        allergies: [{ id: 1, description: 'Penicillin' }],
        endVisit: { hasSignature: true, dischargeDisposition: 'Discharge', education: {} },
        vitalSigns: [{ setId: 1, name: 'Pulse', value: '78', rangeFrom: '55', takenBy: 'Nurse' }],
      })
    );

    expect(data).not.toHaveProperty('emCode');
    expect(data).not.toHaveProperty('allergies');
    expect(data.endVisit).not.toHaveProperty('dischargeDisposition');
    expect(data.vitalSigns[0]).not.toHaveProperty('rangeFrom');
    expect(data.vitalSigns[0]).not.toHaveProperty('takenBy');
  });

  it('should trim text and read blank text as null', () => {
    const data = dataOf(message({ impression: '  Lumbar strain.  ', plan: '   ' }));

    expect(data.impression).toBe('Lumbar strain.');
    expect(data.plan).toBeNull();
  });

  it('should read a vital sign value sent as a number as text', () => {
    const data = dataOf(message({ vitalSigns: [{ name: 'Pulse', value: 78 }] }));

    expect(data.vitalSigns[0].value).toBe('78');
  });

  it('should read missing flags as false', () => {
    const data = dataOf(
      message({
        illnesses: [{ chiefComplaint: 'Back pain' }],
        endVisit: { recommendation: 'Rest' },
      })
    );

    expect(data.illnesses[0].isCurrent).toBe(false);
    expect(data.endVisit?.hasSignature).toBe(false);
    expect(data.endVisit?.sickLeave).toBe(false);
  });

  it('should refuse a date and time that is not yyyy-MM-ddTHH:mm:ss', () => {
    expect(errorsOf(message({ visitEndedAt: '24/11/2026 10:30' }))).toContain(
      'visitEndedAt must be a yyyy-MM-ddTHH:mm:ss date and time.'
    );
  });

  it('should refuse text with a NUL character', () => {
    expect(errorsOf(message({ impression: 'bad\u0000text' }))).toContain(
      'impression must not contain a NUL character.'
    );
    expect(errorsOf(message({ vitalSigns: [{ name: 'Pulse', value: '7\u00008' }] }))).toContain(
      'vitalSigns.value must not contain a NUL character.'
    );
  });

  it('should refuse text with a lone surrogate, but keep a whole one', () => {
    expect(errorsOf(message({ impression: 'bad\ud800text' }))).toContain(
      'impression must not contain a broken character.'
    );
    expect(errorsOf(message({ vitalSigns: [{ name: 'Pulse', value: '7\udc008' }] }))).toContain(
      'vitalSigns.value must not contain a broken character.'
    );
    expect(dataOf(message({ impression: 'Pain 😣' })).impression).toBe('Pain 😣');
  });

  it.each(['visitSourceId', 'patientSourceId'])(
    'should accept %s up to 2147483647 and refuse one above',
    (field) => {
      expect(errorsOf(message({ [field]: 2_147_483_647 }))).toEqual([]);
      expect(errorsOf(message({ [field]: 2_147_483_648 }))).toEqual([
        `${field} must be at most 2147483647.`,
      ]);
    }
  );

  it('should refuse a list that is not a list', () => {
    expect(errorsOf(message({ diagnoses: 'J45' }))).toContain('diagnoses must be a list.');
  });

  it('should accept a removal without data', () => {
    expect(
      consultationSyncMessageSchema.safeParse({
        sourceId: 14988,
        sourceVersion: 48214,
        hash: HASH,
        operation: 'removed',
      }).success
    ).toBe(true);
  });

  it('should re-validate its own output to the same value', () => {
    const parsed = consultationSyncMessageSchema.parse(
      message({
        visitEndedAt: '2026-11-24T10:30:00',
        vitalSigns: [{ setId: 1, takenAt: '2026-11-24T09:00:00', name: 'Pulse', value: '78' }],
        reviewOfSystems: { resp: { status: 'Abnormal', notes: 'Wheeze' } },
        physicalExam: { ayurveda: { prakriti: 'Vata-Pitta' } },
      })
    );

    expect(consultationSyncMessageSchema.parse(parsed)).toEqual(parsed);
  });
});
