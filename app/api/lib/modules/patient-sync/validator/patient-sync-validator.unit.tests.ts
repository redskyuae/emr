import { beforeEach, describe, expect, it, vi } from 'vitest';

import { sourceSyncRepository } from '../../source-sync/repository/source-sync-repository';
import { patientSyncRepository } from '../repository/patient-sync-repository';
import type { SyncedPatient } from '../schemas/patient-sync-schema';
import { validatePatientSync } from './patient-sync-validator';

vi.mock('../../source-sync/repository/source-sync-repository', () => ({
  sourceSyncRepository: { findRemoval: vi.fn(), recordRemoval: vi.fn() },
}));

vi.mock('../repository/patient-sync-repository', () => ({
  patientSyncRepository: {
    findStateId: vi.fn(),
    findCountryId: vi.fn(),
    findLanguageId: vi.fn(),
    findReligionId: vi.fn(),
    findPatientByMrn: vi.fn(),
    findNationalityId: vi.fn(),
    findPatientBySourceId: vi.fn(),
  },
}));

const repo = vi.mocked(patientSyncRepository);
const sourceSync = vi.mocked(sourceSyncRepository);
const context = { tenantId: 'tenant-1', timeZone: 'Asia/Dubai' };
const HASH = 'a'.repeat(64);
const OTHER_HASH = 'b'.repeat(64);
const STAMP = { sourceId: 4512, sourceVersion: 3, sourceHash: HASH };

function sourcePatient(overrides: Record<string, unknown> = {}) {
  return {
    mrn: 'MF1234',
    tempMrn: null,
    title: 'Mrs',
    firstName: 'Asha',
    middleName: null,
    lastName: 'Rao',
    genderCode: 'F',
    dateOfBirth: '1988-04-12',
    maritalStatusCode: 'M',
    mobile: '0501234567',
    email: 'asha@example.com',
    address: { full: 'Villa 7', city: 'Abu Dhabi', emirate: 'Abu Dhabi', country: 'UAE' },
    nationality: 'Indian',
    religion: 'Hindu',
    emiratesId: '784-1988-1234567-1',
    passportNumber: 'J8369854',
    uid: null,
    isVip: false,
    isActive: true,
    languages: ['Malayalam', 'English'],
    ...overrides,
  };
}

function message(overrides: Record<string, unknown> = {}) {
  return {
    sourceId: 4512,
    sourceVersion: 3,
    hash: HASH,
    operation: 'upsert',
    mergedIntoSourceId: null,
    data: sourcePatient(),
    ...overrides,
  };
}

function existingPatient(overrides: Partial<SyncedPatient> = {}): SyncedPatient {
  return {
    id: 70,
    mrn: 'MF1234',
    isActive: true,
    isDeleted: false,
    sourceId: 4512,
    sourceVersion: 2,
    sourceHash: OTHER_HASH,
    ...overrides,
  };
}

const expectedValues = {
  mrn: 'MF1234',
  phone: '0501234567',
  stateId: 21,
  countryId: 1,
  isVip: false,
  isActive: true,
  title: 'mrs',
  gender: 'female',
  email: 'asha@example.com',
  uid: null,
  city: 'Abu Dhabi',
  firstName: 'Asha',
  lastName: 'Rao',
  middleName: null,
  dateOfBirth: '1988-04-12',
  emiratesId: '784198812345671',
  languageId: 31,
  religionId: 41,
  addressLine1: 'Villa 7',
  maritalStatus: 'married',
  nationalityId: 51,
  passportNumber: 'J8369854',
  registrationStatus: 'registered',
};

beforeEach(() => {
  vi.resetAllMocks();
  repo.findPatientBySourceId.mockResolvedValue(undefined);
  repo.findPatientByMrn.mockResolvedValue(undefined);
  repo.findCountryId.mockResolvedValue(1);
  repo.findStateId.mockResolvedValue({ id: 21, countryId: 1 });
  repo.findLanguageId.mockResolvedValue(31);
  repo.findReligionId.mockResolvedValue(41);
  repo.findNationalityId.mockResolvedValue(51);
  sourceSync.findRemoval.mockResolvedValue(undefined);
});

describe('validatePatientSync', () => {
  it('should reject an invalid message without reading the database', async () => {
    expect(await validatePatientSync({ sourceId: 'x' }, context)).toMatchObject({
      success: false,
      status: 400,
    });
    for (const read of [...Object.values(repo), sourceSync.findRemoval]) {
      expect(read).not.toHaveBeenCalled();
    }
  });

  it('should plan to create a new Source Patient with its mapped values', async () => {
    expect(await validatePatientSync(message(), context)).toEqual({
      success: true,
      data: { action: 'create', tenantId: 'tenant-1', stamp: STAMP, values: expectedValues },
    });
    expect(repo.findPatientBySourceId).toHaveBeenCalledWith('tenant-1', 4512);
    expect(repo.findPatientByMrn).toHaveBeenCalledWith('tenant-1', 'MF1234');
    expect(repo.findReligionId).toHaveBeenCalledWith(['hindu', 'hinduism']);
    expect(repo.findNationalityId).toHaveBeenCalledWith(['indian']);
    expect(repo.findStateId).toHaveBeenCalledWith('Abu Dhabi', 1);
  });

  it('should take the first language the EMR knows', async () => {
    repo.findLanguageId.mockResolvedValueOnce(undefined).mockResolvedValueOnce(32);

    expect(await validatePatientSync(message(), context)).toMatchObject({
      data: { values: { languageId: 32 } },
    });
    expect(repo.findLanguageId).toHaveBeenNthCalledWith(1, ['malayalam']);
    expect(repo.findLanguageId).toHaveBeenNthCalledWith(2, ['english']);
  });

  it('should leave unmatched reference data empty and take the country from the emirate', async () => {
    repo.findCountryId.mockResolvedValue(undefined);
    repo.findStateId.mockResolvedValue({ id: 21, countryId: 9 });
    repo.findLanguageId.mockResolvedValue(undefined);
    repo.findReligionId.mockResolvedValue(undefined);
    repo.findNationalityId.mockResolvedValue(undefined);

    expect(await validatePatientSync(message(), context)).toMatchObject({
      data: {
        values: {
          stateId: 21,
          countryId: 9,
          languageId: null,
          religionId: null,
          nationalityId: null,
        },
      },
    });
    expect(repo.findStateId).toHaveBeenCalledWith('Abu Dhabi', null);
  });

  it('should register a Patient known only by a temporary MRN as provisional', async () => {
    const data = sourcePatient({ mrn: null, tempMrn: 'T-77' });

    expect(await validatePatientSync(message({ data }), context)).toMatchObject({
      data: { values: { mrn: 'T-77', registrationStatus: 'provisional' } },
    });
  });

  it('should reject a Source Patient with no MRN of either kind', async () => {
    const data = sourcePatient({ mrn: null, tempMrn: null });

    expect(await validatePatientSync(message({ data }), context)).toEqual({
      success: false,
      status: 422,
      errors: ['Source Patient 4512 has no mrn or tempMrn.'],
    });
  });

  it('should reject an MRN too long for the Patient record without looking it up', async () => {
    const data = sourcePatient({ mrn: '12345678901234567890X' });

    expect(await validatePatientSync(message({ data }), context)).toEqual({
      success: false,
      status: 422,
      errors: ['Source Patient 4512 has an MRN longer than 20 characters.'],
    });
    expect(repo.findPatientByMrn).not.toHaveBeenCalled();
  });

  it('should accept an MRN of exactly 20 characters', async () => {
    const data = sourcePatient({ mrn: '12345678901234567890' });

    expect(await validatePatientSync(message({ data }), context)).toMatchObject({
      data: { action: 'create', values: { mrn: '12345678901234567890' } },
    });
  });

  it('should reject a Source Patient with no first name or mobile before any lookup', async () => {
    const data = sourcePatient({ firstName: null, mobile: '  ' });

    expect(await validatePatientSync(message({ data }), context)).toEqual({
      success: false,
      status: 422,
      errors: ['Source Patient 4512 has no firstName.', 'Source Patient 4512 has no mobile.'],
    });
    expect(repo.findNationalityId).not.toHaveBeenCalled();
  });

  it('should use a placeholder last name when the Source Patient has none', async () => {
    const data = sourcePatient({ lastName: null });

    expect(await validatePatientSync(message({ data }), context)).toMatchObject({
      data: { values: { lastName: '-' } },
    });
  });

  it('should skip a message older than, or the same as, the stored Source Patient', async () => {
    for (const existing of [
      existingPatient({ sourceVersion: 4 }),
      existingPatient({ sourceVersion: 3, sourceHash: HASH }),
    ]) {
      repo.findPatientBySourceId.mockResolvedValue(existing);

      expect(await validatePatientSync(message(), context)).toEqual({
        success: true,
        data: {
          action: 'skip',
          reason: 'stale',
          tenantId: 'tenant-1',
          stamp: STAMP,
          patientId: 70,
          mrn: 'MF1234',
        },
      });
    }
    expect(repo.findPatientByMrn).not.toHaveBeenCalled();
  });

  it('should leave the MRN off a stale skip of a removed Patient', async () => {
    repo.findPatientBySourceId.mockResolvedValue(
      existingPatient({ sourceVersion: 4, isDeleted: true })
    );

    expect(await validatePatientSync(message(), context)).toMatchObject({
      data: { action: 'skip', reason: 'stale', patientId: 70, mrn: undefined },
    });
  });

  it('should not bring back a removed Patient with a same-version correction', async () => {
    repo.findPatientBySourceId.mockResolvedValue(
      existingPatient({ sourceVersion: 3, sourceHash: OTHER_HASH, isDeleted: true })
    );

    expect(await validatePatientSync(message(), context)).toMatchObject({
      data: { action: 'skip', reason: 'stale', patientId: 70, mrn: undefined },
    });
    expect(repo.findPatientByMrn).not.toHaveBeenCalled();
  });

  it('should skip an upsert no newer than the removal of a Source Patient the EMR never stored', async () => {
    for (const removal of [
      { sourceVersion: 4, sourceHash: OTHER_HASH },
      { sourceVersion: 3, sourceHash: HASH },
      // A same-version upsert with other content does not bring a removed record back.
      { sourceVersion: 3, sourceHash: OTHER_HASH },
    ]) {
      sourceSync.findRemoval.mockResolvedValue(removal);

      expect(await validatePatientSync(message(), context)).toEqual({
        success: true,
        data: { action: 'skip', reason: 'stale', tenantId: 'tenant-1', stamp: STAMP },
      });
    }
    expect(sourceSync.findRemoval).toHaveBeenCalledWith('tenant-1', 'patient', 4512);
    expect(repo.findPatientByMrn).not.toHaveBeenCalled();
  });

  it('should create a Source Patient from an upsert newer than its recorded removal', async () => {
    sourceSync.findRemoval.mockResolvedValue({ sourceVersion: 2, sourceHash: OTHER_HASH });

    expect(await validatePatientSync(message(), context)).toMatchObject({
      success: true,
      data: { action: 'create' },
    });
  });

  it('should update a known Source Patient', async () => {
    repo.findPatientBySourceId.mockResolvedValue(existingPatient());

    expect(await validatePatientSync(message(), context)).toEqual({
      success: true,
      data: {
        action: 'update',
        tenantId: 'tenant-1',
        stamp: STAMP,
        patientId: 70,
        values: expectedValues,
      },
    });
    expect(repo.findPatientByMrn).not.toHaveBeenCalled();
  });

  it('should take over a Patient registered in the EMR under the same MRN', async () => {
    repo.findPatientByMrn.mockResolvedValue(existingPatient({ id: 80, sourceId: null }));

    expect(await validatePatientSync(message(), context)).toMatchObject({
      success: true,
      data: { action: 'update', patientId: 80 },
    });
  });

  it('should refuse an MRN that belongs to another Source Patient', async () => {
    repo.findPatientByMrn.mockResolvedValue(existingPatient({ id: 80, sourceId: 9999 }));

    expect(await validatePatientSync(message(), context)).toEqual({
      success: false,
      status: 422,
      errors: ['Source Patient 4512 has an MRN that belongs to another Patient.'],
    });
  });

  it('should refuse to move a synced Patient onto an MRN another Patient holds', async () => {
    repo.findPatientBySourceId.mockResolvedValue(existingPatient({ mrn: 'MF0001' }));
    repo.findPatientByMrn.mockResolvedValue(existingPatient({ id: 80, sourceId: null }));

    expect(await validatePatientSync(message(), context)).toMatchObject({
      success: false,
      errors: ['Source Patient 4512 has an MRN that belongs to another Patient.'],
    });
  });

  it('should let a synced Patient change to an MRN nobody holds', async () => {
    repo.findPatientBySourceId.mockResolvedValue(existingPatient({ mrn: 'MF0001' }));

    expect(await validatePatientSync(message(), context)).toMatchObject({
      success: true,
      data: { action: 'update', patientId: 70, values: { mrn: 'MF1234' } },
    });
  });

  it.each(['removed', 'merged'])(
    'should plan to remove a known Patient on %s',
    async (operation) => {
      repo.findPatientBySourceId.mockResolvedValue(existingPatient());

      expect(
        await validatePatientSync(
          message({ operation, mergedIntoSourceId: 4513, data: undefined }),
          context
        )
      ).toEqual({
        success: true,
        data: { action: 'remove', tenantId: 'tenant-1', stamp: STAMP, patientId: 70 },
      });
    }
  );

  it('should record the removal of a Source Patient the EMR never received', async () => {
    expect(
      await validatePatientSync(message({ operation: 'removed', data: undefined }), context)
    ).toEqual({
      success: true,
      data: { action: 'record-removal', tenantId: 'tenant-1', stamp: STAMP },
    });
    expect(sourceSync.findRemoval).not.toHaveBeenCalled();
  });
});
