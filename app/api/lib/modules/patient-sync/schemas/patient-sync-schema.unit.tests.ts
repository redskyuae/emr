import { describe, expect, it } from 'vitest';

import { patientSyncMessageSchema } from './patient-sync-schema';

function sourcePatient(overrides: Record<string, unknown> = {}) {
  return {
    mrn: ' MF1234 ',
    tempMrn: null,
    facilityCode: 'MF3569',
    title: 'Mrs',
    firstName: 'Asha',
    middleName: null,
    lastName: 'Rao',
    genderCode: 'F',
    dateOfBirth: '1988-04-12',
    maritalStatusCode: 'M',
    mobile: '0501234567',
    email: null,
    address: { full: 'Villa 7, Al Reem', city: 'Abu Dhabi', emirate: 'Abu Dhabi', country: null },
    nationality: 'Indian',
    religion: 'Hindu',
    emiratesId: '784-1988-1234567-1',
    emiratesIdType: null,
    passportNumber: null,
    uid: null,
    isVip: false,
    isActive: true,
    isDeceased: false,
    deceasedDate: null,
    languages: [' Malayalam ', 'English'],
    ...overrides,
  };
}

function message(overrides: Record<string, unknown> = {}) {
  return {
    sourceId: 4512,
    sourceVersion: 1,
    hash: 'A'.repeat(64),
    operation: 'upsert',
    mergedIntoSourceId: null,
    data: sourcePatient(),
    ...overrides,
  };
}

const errorsOf = (value: unknown) => {
  const result = patientSyncMessageSchema.safeParse(value);
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
};

describe('patientSyncMessageSchema', () => {
  it('should parse an upsert, trimming text and dropping fields the EMR does not store', () => {
    const parsed = patientSyncMessageSchema.parse(message());

    expect(parsed).toMatchObject({
      sourceId: 4512,
      hash: 'a'.repeat(64),
      operation: 'upsert',
      data: { mrn: 'MF1234', languages: ['Malayalam', 'English'] },
    });
    expect(parsed.operation === 'upsert' && parsed.data).not.toHaveProperty('facilityCode');
    expect(parsed.operation === 'upsert' && parsed.data).not.toHaveProperty('isDeceased');
  });

  it('should read a missing address and languages as empty', () => {
    const parsed = patientSyncMessageSchema.parse(
      message({ data: sourcePatient({ address: null, languages: null }) })
    );

    expect(parsed.operation === 'upsert' && parsed.data).toMatchObject({
      address: { full: null, city: null, emirate: null, country: null },
      languages: [],
    });
  });

  it('should reject a NUL character in a name or a language', () => {
    expect(
      errorsOf(
        message({ data: sourcePatient({ firstName: 'Ra\u0000vi', languages: ['Hi\u0000'] }) })
      )
    ).toEqual([
      'firstName must not contain a NUL character.',
      'languages must not contain a NUL character.',
    ]);
  });

  it.each(['1988-02-30', '0000-01-01', '12/04/1988', '1988-04-12T00:00:00'])(
    'should reject the date of birth %s',
    (dateOfBirth) => {
      expect(errorsOf(message({ data: sourcePatient({ dateOfBirth }) }))).toEqual([
        'dateOfBirth must be a yyyy-MM-dd date.',
      ]);
    }
  );

  it('should accept a four-digit year below 100 as written', () => {
    const parsed = patientSyncMessageSchema.parse(
      message({ data: sourcePatient({ dateOfBirth: '0099-01-01' }) })
    );

    expect(parsed.operation === 'upsert' && parsed.data.dateOfBirth).toBe('0099-01-01');
  });

  it.each(['isVip', 'isActive'])('should require %s', (flag) => {
    expect(errorsOf(message({ data: sourcePatient({ [flag]: undefined }) }))).toEqual([
      `${flag} must be true or false.`,
    ]);
  });

  it.each(['isVip', 'isActive'])('should require %s to be a boolean', (flag) => {
    expect(errorsOf(message({ data: sourcePatient({ [flag]: 'yes' }) }))).toEqual([
      `${flag} must be true or false.`,
    ]);
  });

  it('should require languages to be a list of text', () => {
    expect(errorsOf(message({ data: sourcePatient({ languages: 'Malayalam' }) }))).toEqual([
      'languages must be a list of text.',
    ]);
  });

  it('should require data on an upsert', () => {
    expect(errorsOf(message({ data: undefined }))).toEqual([
      'data must be a Source Patient object.',
    ]);
  });

  it('should accept a removed message without data', () => {
    expect(errorsOf(message({ operation: 'removed', data: undefined }))).toEqual([]);
  });
});
