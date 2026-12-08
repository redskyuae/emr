import { describe, expect, it } from 'vitest';

import { visitSyncMessageSchema } from './visit-sync-schema';

const HASH = 'A'.repeat(64);

function sourceVisit(overrides: Record<string, unknown> = {}) {
  return {
    patientSourceId: 4512,
    mrn: ' DH-1042 ',
    visitNumber: 'V-88',
    visitDate: '2026-12-08T09:30:00',
    visitEndDate: null,
    visitType: 'OPD',
    visitMode: 'NewVisit',
    visitClassification: 'Cash',
    clinicianLicense: 'GA3674',
    clinicianName: 'Dr Anuraj',
    department: 'Ayurveda',
    purposeOfVisit: 'Lower back pain',
    admitSource: null,
    patientClass: 'O',
    tokenNumber: 7,
    facilityCode: 'DH01',
    appointmentSourceId: null,
    doctorAppointmentSourceId: null,
    parentVisitSourceId: null,
    isCancelled: false,
    cancellationReason: null,
    isDoctorAssessmentDone: false,
    doctorAssessmentCompletedAt: null,
    isEnded: false,
    isDischarged: false,
    dischargeDate: null,
    isTemporary: false,
    ...overrides,
  };
}

function message(overrides: Record<string, unknown> = {}) {
  return {
    sourceId: 901,
    sourceVersion: 3,
    hash: HASH,
    operation: 'upsert',
    mergedIntoSourceId: null,
    data: sourceVisit(),
    ...overrides,
  };
}

function errorsOf(payload: unknown) {
  const result = visitSyncMessageSchema.safeParse(payload);
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
}

describe('visitSyncMessageSchema', () => {
  it('should parse an upsert, trimming text and lower-casing the hash', () => {
    const result = visitSyncMessageSchema.parse(message());

    expect(result).toMatchObject({
      sourceId: 901,
      sourceVersion: 3,
      hash: 'a'.repeat(64),
      operation: 'upsert',
      data: { patientSourceId: 4512, mrn: 'DH-1042', visitDate: '2026-12-08T09:30:00' },
    });
  });

  it('should reject a NUL character in text the EMR keeps', () => {
    expect(errorsOf(message({ data: sourceVisit({ purposeOfVisit: 'Back\u0000pain' }) }))).toEqual([
      'purposeOfVisit must not contain a NUL character.',
    ]);
  });

  it('should accept a NUL character in a field the EMR drops', () => {
    expect(errorsOf(message({ data: sourceVisit({ clinicianName: 'Dr\u0000Anuraj' }) }))).toEqual(
      []
    );
  });

  it('should drop the Source Visit fields the EMR does not store', () => {
    const result = visitSyncMessageSchema.parse(message());

    expect(result.operation === 'upsert' && result.data).not.toHaveProperty('visitMode');
    expect(result.operation === 'upsert' && result.data).not.toHaveProperty('tokenNumber');
  });

  it('should accept an unknown visitMode without rejecting the Visit', () => {
    expect(errorsOf(message({ data: sourceVisit({ visitMode: 'SomethingNew' }) }))).toEqual([]);
  });

  it('should accept an MRN of 20 characters after trimming', () => {
    expect(errorsOf(message({ data: sourceVisit({ mrn: ` ${'X'.repeat(20)} ` }) }))).toEqual([]);
  });

  it('should reject an MRN longer than 20 characters', () => {
    expect(errorsOf(message({ data: sourceVisit({ mrn: 'X'.repeat(21) }) }))).toEqual([
      'mrn must be at most 20 characters.',
    ]);
  });

  it('should turn blank and missing optional text into null', () => {
    const data = sourceVisit({ mrn: '   ', purposeOfVisit: undefined });
    const result = visitSyncMessageSchema.parse(message({ data }));

    expect(result.operation === 'upsert' && result.data.mrn).toBeNull();
    expect(result.operation === 'upsert' && result.data.purposeOfVisit).toBeNull();
  });

  it('should accept fractional seconds on a date and time', () => {
    expect(
      errorsOf(message({ data: sourceVisit({ visitDate: '2026-12-08T09:30:00.123' }) }))
    ).toEqual([]);
  });

  it.each(['2026-12-08', '2026-12-08 09:30:00', '2026-02-30T09:30:00', '2026-12-08T24:00:00'])(
    'should reject the date and time %s',
    (visitDate) => {
      expect(errorsOf(message({ data: sourceVisit({ visitDate }) }))).toEqual([
        'visitDate must be a yyyy-MM-ddTHH:mm:ss date and time.',
      ]);
    }
  );

  it('should reject a hash that is not 64 hexadecimal characters', () => {
    expect(errorsOf(message({ hash: 'abc' }))).toEqual(['hash must be 64 hexadecimal characters.']);
    expect(errorsOf(message({ hash: 'g'.repeat(64) }))).toEqual([
      'hash must be 64 hexadecimal characters.',
    ]);
  });

  it('should reject a non-positive sourceId and a negative sourceVersion', () => {
    expect(errorsOf(message({ sourceId: 0, sourceVersion: -1 }))).toEqual([
      'sourceId must be a positive integer.',
      'sourceVersion must be a non-negative integer.',
    ]);
  });

  it('should reject an unknown operation', () => {
    expect(errorsOf(message({ operation: 'deleted' }))).toEqual([
      'operation must be upsert, removed or merged.',
    ]);
  });

  it('should require data on an upsert', () => {
    expect(errorsOf(message({ data: undefined }))).toEqual(['data must be a Source Visit object.']);
  });

  it('should require the Visit flags to be booleans', () => {
    expect(errorsOf(message({ data: sourceVisit({ isCancelled: 'no' }) }))).toEqual([
      'isCancelled must be true or false.',
    ]);
  });

  it('should accept a removed message without data', () => {
    expect(errorsOf(message({ operation: 'removed', data: undefined }))).toEqual([]);
  });

  it('should require mergedIntoSourceId on a merged message', () => {
    expect(errorsOf(message({ operation: 'merged', data: undefined }))).toEqual([
      'mergedIntoSourceId must be a positive integer.',
    ]);
    expect(
      errorsOf(message({ operation: 'merged', mergedIntoSourceId: 902, data: undefined }))
    ).toEqual([]);
  });
});
