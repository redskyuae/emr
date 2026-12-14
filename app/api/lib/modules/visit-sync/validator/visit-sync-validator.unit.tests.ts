import { beforeEach, describe, expect, it, vi } from 'vitest';

import { sourceSyncRepository } from '../../source-sync/repository/source-sync-repository';
import { visitSyncRepository } from '../repository/visit-sync-repository';
import { visitSyncMessageSchema, type SyncedVisit } from '../schemas/visit-sync-schema';
import { validateReleaseParkedVisits, validateVisitSync } from './visit-sync-validator';

vi.mock('../../source-sync/repository/source-sync-repository', () => ({
  sourceSyncRepository: { findRemoval: vi.fn(), recordRemoval: vi.fn() },
}));

vi.mock('../repository/visit-sync-repository', () => ({
  visitSyncRepository: {
    findVisitBySourceId: vi.fn(),
    findPatientIdByMrn: vi.fn(),
    findPatientIdBySourceId: vi.fn(),
    findDoctorIdByRegistrationNumber: vi.fn(),
    findVisitTypeByCodeOrName: vi.fn(),
    findAdmitSourceIdByCodeOrName: vi.fn(),
  },
}));

const repo = vi.mocked(visitSyncRepository);
const sourceSync = vi.mocked(sourceSyncRepository);
const context = { tenantId: 'tenant-1', timeZone: 'Asia/Dubai' };
const NOW = new Date('2026-12-08T12:00:00.000Z');
const HASH = 'a'.repeat(64);
const OTHER_HASH = 'b'.repeat(64);
const STAMP = { sourceId: 901, sourceVersion: 3, sourceHash: HASH };

function sourceVisit(overrides: Record<string, unknown> = {}) {
  return {
    patientSourceId: 4512,
    mrn: 'DH-1042',
    visitNumber: 'V-88',
    visitDate: '2026-12-08T09:30:00',
    visitEndDate: null,
    visitType: 'Follow Up',
    clinicianLicense: 'GA3674',
    purposeOfVisit: 'Lower back pain',
    admitSource: 'Walk-in',
    isCancelled: false,
    cancellationReason: 'Should not be stored',
    isDoctorAssessmentDone: false,
    doctorAssessmentCompletedAt: null,
    isEnded: false,
    isDischarged: false,
    dischargeDate: null,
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

function existingVisit(overrides: Partial<SyncedVisit> = {}): SyncedVisit {
  return {
    id: 55,
    status: 'CHECKED_IN',
    doctorId: 3,
    visitDate: '2026-12-08',
    isDeleted: false,
    sourceVersion: 2,
    sourceHash: OTHER_HASH,
    checkedInAt: new Date('2026-12-08T05:30:00.000Z'),
    consultationStartedAt: null,
    completedAt: null,
    cancelledAt: null,
    ...overrides,
  };
}

const expectedValues = {
  status: 'CHECKED_IN',
  patientId: 7,
  doctorId: 3,
  visitTypeId: 11,
  admitSourceId: 4,
  visitDate: '2026-12-08',
  checkedInAt: new Date('2026-12-08T05:30:00.000Z'),
  legacyVisitNumber: 'V-88',
  chiefComplaint: 'Lower back pain',
  cancellationReason: null,
  consultationStartedAt: null,
  completedAt: null,
  cancelledAt: null,
};

beforeEach(() => {
  vi.resetAllMocks();
  repo.findVisitBySourceId.mockResolvedValue(undefined);
  repo.findPatientIdBySourceId.mockResolvedValue(7);
  repo.findPatientIdByMrn.mockResolvedValue(undefined);
  repo.findDoctorIdByRegistrationNumber.mockResolvedValue(3);
  repo.findVisitTypeByCodeOrName.mockResolvedValue({ id: 11, code: 'FUP' });
  repo.findAdmitSourceIdByCodeOrName.mockResolvedValue(4);
  sourceSync.findRemoval.mockResolvedValue(undefined);
});

describe('validateVisitSync', () => {
  it('should reject an invalid message without reading the database', async () => {
    const result = await validateVisitSync({ sourceId: 'x' }, context, NOW);

    expect(result).toMatchObject({ success: false, status: 400 });
    for (const read of [...Object.values(repo), sourceSync.findRemoval]) {
      expect(read).not.toHaveBeenCalled();
    }
  });

  it('should reject an MRN longer than the Patient MRN column', async () => {
    const data = sourceVisit({ mrn: 'X'.repeat(21) });

    expect(await validateVisitSync(message({ data }), context, NOW)).toEqual({
      success: false,
      status: 400,
      errors: ['mrn must be at most 20 characters.'],
    });
  });

  it('should plan to create a new Source Visit with its resolved references', async () => {
    const result = await validateVisitSync(message(), context, NOW);

    expect(result).toEqual({
      success: true,
      data: {
        action: 'create',
        tenantId: 'tenant-1',
        stamp: { sourceId: 901, sourceVersion: 3, sourceHash: HASH },
        values: expectedValues,
      },
    });
    expect(repo.findVisitBySourceId).toHaveBeenCalledWith('tenant-1', 901);
    expect(repo.findPatientIdBySourceId).toHaveBeenCalledWith('tenant-1', 4512);
    expect(repo.findPatientIdByMrn).not.toHaveBeenCalled();
    expect(repo.findDoctorIdByRegistrationNumber).toHaveBeenCalledWith('tenant-1', 'GA3674');
    expect(repo.findVisitTypeByCodeOrName).toHaveBeenCalledWith('tenant-1', 'Follow Up');
    expect(repo.findAdmitSourceIdByCodeOrName).toHaveBeenCalledWith('tenant-1', 'walk-in');
  });

  it('should skip a message older than the stored Source Visit', async () => {
    repo.findVisitBySourceId.mockResolvedValue(existingVisit({ sourceVersion: 4 }));

    expect(await validateVisitSync(message(), context, NOW)).toEqual({
      success: true,
      data: { action: 'skip', reason: 'stale', tenantId: 'tenant-1', stamp: STAMP, visitId: 55 },
    });
    expect(repo.findPatientIdBySourceId).not.toHaveBeenCalled();
  });

  it('should skip a redelivered message with the same version and hash', async () => {
    repo.findVisitBySourceId.mockResolvedValue(
      existingVisit({ sourceVersion: 3, sourceHash: HASH })
    );

    expect(await validateVisitSync(message(), context, NOW)).toMatchObject({
      success: true,
      data: { action: 'skip', reason: 'stale' },
    });
  });

  it('should apply the same version when its content hash changed', async () => {
    repo.findVisitBySourceId.mockResolvedValue(
      existingVisit({ sourceVersion: 3, sourceHash: OTHER_HASH })
    );

    expect(await validateVisitSync(message(), context, NOW)).toMatchObject({
      success: true,
      data: {
        action: 'update',
        visitId: 55,
        expectedStatus: 'CHECKED_IN',
        reallocateQueueToken: false,
      },
    });
  });

  it('should not bring back a removed Visit with a same-version correction', async () => {
    repo.findVisitBySourceId.mockResolvedValue(
      existingVisit({ sourceVersion: 3, sourceHash: OTHER_HASH, isDeleted: true })
    );

    expect(await validateVisitSync(message(), context, NOW)).toMatchObject({
      success: true,
      data: { action: 'skip', reason: 'stale', visitId: 55 },
    });
  });

  it('should reallocate the Queue Token when the Doctor, day or deletion changes', async () => {
    for (const existing of [
      existingVisit({ doctorId: 9 }),
      existingVisit({ visitDate: '2026-12-07' }),
      existingVisit({ isDeleted: true }),
    ]) {
      repo.findVisitBySourceId.mockResolvedValue(existing);

      expect(await validateVisitSync(message(), context, NOW)).toMatchObject({
        success: true,
        data: { action: 'update', reallocateQueueToken: true },
      });
    }
  });

  it('should keep a status the EMR reached while the Source Visit is open', async () => {
    repo.findVisitBySourceId.mockResolvedValue(
      existingVisit({
        status: 'IN_CONSULTATION',
        consultationStartedAt: new Date('2026-12-08T06:00:00.000Z'),
      })
    );

    expect(await validateVisitSync(message(), context, NOW)).toMatchObject({
      success: true,
      data: {
        action: 'update',
        expectedStatus: 'IN_CONSULTATION',
        values: {
          status: 'IN_CONSULTATION',
          consultationStartedAt: new Date('2026-12-08T06:00:00.000Z'),
        },
      },
    });
  });

  it('should store the cancellation reason only on a cancelled Visit', async () => {
    const data = sourceVisit({ isCancelled: true, cancellationReason: 'Patient left' });

    expect(await validateVisitSync(message({ data }), context, NOW)).toMatchObject({
      success: true,
      data: {
        values: { status: 'CANCELLED', cancellationReason: 'Patient left', cancelledAt: NOW },
      },
    });
  });

  it('should clip the purpose of visit to the chief complaint limit', async () => {
    const data = sourceVisit({ purposeOfVisit: 'x'.repeat(600) });
    const result = await validateVisitSync(message({ data }), context, NOW);

    expect(result.success && result.data.action === 'create' && result.data.values).toMatchObject({
      chiefComplaint: 'x'.repeat(500),
    });
  });

  it('should fall back to the OPD VisitType when visitType names none', async () => {
    repo.findVisitTypeByCodeOrName
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ id: 12, code: 'OPD' });

    expect(await validateVisitSync(message(), context, NOW)).toMatchObject({
      success: true,
      data: { values: { visitTypeId: 12 } },
    });
    expect(repo.findVisitTypeByCodeOrName).toHaveBeenLastCalledWith('tenant-1', 'OPD');
  });

  it('should reject a Source Visit when no VisitType matches and there is no OPD', async () => {
    repo.findVisitTypeByCodeOrName.mockResolvedValue(undefined);

    expect(await validateVisitSync(message(), context, NOW)).toEqual({
      success: false,
      status: 422,
      errors: ['No VisitType matches Follow Up and the Tenant has no OPD VisitType.'],
    });
  });

  it('should reject an OPD Consultation whose Doctor is not found', async () => {
    repo.findVisitTypeByCodeOrName.mockResolvedValue({ id: 12, code: 'OPD' });
    repo.findDoctorIdByRegistrationNumber.mockResolvedValue(undefined);

    expect(await validateVisitSync(message(), context, NOW)).toEqual({
      success: false,
      status: 422,
      errors: ['No Doctor has registration number GA3674.'],
    });
  });

  it('should reject an OPD Consultation with no clinicianLicense', async () => {
    repo.findVisitTypeByCodeOrName.mockResolvedValue({ id: 12, code: 'OPD' });
    const data = sourceVisit({ clinicianLicense: null });

    expect(await validateVisitSync(message({ data }), context, NOW)).toMatchObject({
      success: false,
      errors: ['Source Visit 901 is an OPD Consultation with no clinicianLicense.'],
    });
    expect(repo.findDoctorIdByRegistrationNumber).not.toHaveBeenCalled();
  });

  it('should store a Visit of another type without a Doctor when none is found', async () => {
    repo.findDoctorIdByRegistrationNumber.mockResolvedValue(undefined);

    expect(await validateVisitSync(message(), context, NOW)).toMatchObject({
      success: true,
      data: { values: { doctorId: null } },
    });
  });

  it('should leave the Admit Source empty when none matches', async () => {
    repo.findAdmitSourceIdByCodeOrName.mockResolvedValue(undefined);

    expect(await validateVisitSync(message(), context, NOW)).toMatchObject({
      success: true,
      data: { values: { admitSourceId: null } },
    });
  });

  it('should find the default Admit Source an HL7 admit source name stands for', async () => {
    repo.findAdmitSourceIdByCodeOrName.mockImplementation(async (_tenantId, key) =>
      key === 'self' ? 6 : undefined
    );

    expect(
      await validateVisitSync(
        message({ data: sourceVisit({ admitSource: 'Patient/Self/Walk-in' }) }),
        context,
        NOW
      )
    ).toMatchObject({ success: true, data: { values: { admitSourceId: 6 } } });
    expect(repo.findAdmitSourceIdByCodeOrName.mock.calls).toEqual([
      ['tenant-1', 'patient/self/walk-in'],
      ['tenant-1', 'self'],
    ]);
  });

  it('should not look up an admit source that says none is known', async () => {
    expect(
      await validateVisitSync(
        message({ data: sourceVisit({ admitSource: 'Information not available' }) }),
        context,
        NOW
      )
    ).toMatchObject({ success: true, data: { values: { admitSourceId: null } } });
    expect(repo.findAdmitSourceIdByCodeOrName).not.toHaveBeenCalled();
  });

  it('should fall back to a Patient already in the EMR with the MRN', async () => {
    repo.findPatientIdBySourceId.mockResolvedValue(undefined);
    repo.findPatientIdByMrn.mockResolvedValue(8);

    expect(await validateVisitSync(message(), context, NOW)).toMatchObject({
      success: true,
      data: { action: 'create', values: { patientId: 8 } },
    });
    expect(repo.findPatientIdByMrn).toHaveBeenCalledWith('tenant-1', 'DH-1042');
  });

  it('should park a Source Visit whose Patient has not arrived, before any other lookup', async () => {
    repo.findPatientIdBySourceId.mockResolvedValue(undefined);
    const payload = message({ data: sourceVisit({ clinicianName: 'Dr \u0000 Rao' }) });
    const validated = visitSyncMessageSchema.parse(payload);

    expect(await validateVisitSync(payload, context, NOW)).toEqual({
      success: true,
      data: {
        action: 'park',
        tenantId: 'tenant-1',
        parked: { stamp: STAMP, message: validated, mrn: 'DH-1042', patientSourceId: 4512 },
      },
    });
    // The validated record drops fields the EMR ignores, and validates to itself on release.
    expect(validated.operation === 'upsert' && validated.data).not.toHaveProperty('clinicianName');
    expect(visitSyncMessageSchema.parse(validated)).toEqual(validated);
    expect(repo.findDoctorIdByRegistrationNumber).not.toHaveBeenCalled();
  });

  it('should park without an MRN lookup when the Source Visit has no MRN', async () => {
    repo.findPatientIdBySourceId.mockResolvedValue(undefined);

    expect(
      await validateVisitSync(message({ data: sourceVisit({ mrn: null }) }), context, NOW)
    ).toMatchObject({ success: true, data: { action: 'park', parked: { mrn: null } } });
    expect(repo.findPatientIdByMrn).not.toHaveBeenCalled();
  });

  it('should reject a Source Visit with no visitDate before the other lookups', async () => {
    const data = sourceVisit({ visitDate: null });

    expect(await validateVisitSync(message({ data }), context, NOW)).toEqual({
      success: false,
      status: 422,
      errors: ['Source Visit 901 has no visitDate.'],
    });
    expect(repo.findDoctorIdByRegistrationNumber).not.toHaveBeenCalled();
  });

  it('should complete an open Source Visit from an earlier day in the Tenant Time Zone', async () => {
    const data = sourceVisit({ visitDate: '2026-12-07T09:30:00' });

    expect(await validateVisitSync(message({ data }), context, NOW)).toMatchObject({
      success: true,
      data: {
        values: {
          status: 'COMPLETED',
          visitDate: '2026-12-07',
          completedAt: new Date('2026-12-07T05:30:00.000Z'),
        },
      },
    });
  });

  it.each(['removed', 'merged'])('should plan to remove a known Visit on %s', async (operation) => {
    repo.findVisitBySourceId.mockResolvedValue(existingVisit());

    expect(
      await validateVisitSync(
        message({ operation, mergedIntoSourceId: 902, data: undefined }),
        context,
        NOW
      )
    ).toEqual({
      success: true,
      data: {
        action: 'remove',
        tenantId: 'tenant-1',
        visitId: 55,
        stamp: { sourceId: 901, sourceVersion: 3, sourceHash: HASH },
      },
    });
    expect(repo.findPatientIdBySourceId).not.toHaveBeenCalled();
  });

  it('should record the removal of a Source Visit the EMR never stored', async () => {
    expect(
      await validateVisitSync(message({ operation: 'removed', data: undefined }), context, NOW)
    ).toEqual({
      success: true,
      data: { action: 'record-removal', tenantId: 'tenant-1', stamp: STAMP },
    });
  });

  it('should skip an upsert no newer than the removal of a Source Visit the EMR never stored', async () => {
    for (const removal of [
      { sourceVersion: 4, sourceHash: OTHER_HASH },
      { sourceVersion: 3, sourceHash: HASH },
      // A same-version upsert with other content does not bring a removed record back.
      { sourceVersion: 3, sourceHash: OTHER_HASH },
    ]) {
      sourceSync.findRemoval.mockResolvedValue(removal);

      expect(await validateVisitSync(message(), context, NOW)).toEqual({
        success: true,
        data: { action: 'skip', reason: 'stale', tenantId: 'tenant-1', stamp: STAMP },
      });
    }
    expect(sourceSync.findRemoval).toHaveBeenCalledWith('tenant-1', 'visit', 901);
    expect(repo.findPatientIdBySourceId).not.toHaveBeenCalled();
  });

  it('should apply an upsert newer than the recorded removal', async () => {
    sourceSync.findRemoval.mockResolvedValue({ sourceVersion: 2, sourceHash: OTHER_HASH });

    expect(await validateVisitSync(message(), context, NOW)).toMatchObject({
      success: true,
      data: { action: 'create' },
    });
  });

  it('should not look for a recorded removal when the Visit exists', async () => {
    repo.findVisitBySourceId.mockResolvedValue(existingVisit());

    await validateVisitSync(message(), context, NOW);

    expect(sourceSync.findRemoval).not.toHaveBeenCalled();
  });
});

describe('validateReleaseParkedVisits', () => {
  it('should accept a positive Patient source id', () => {
    expect(validateReleaseParkedVisits(4512, 'MF1234')).toEqual({
      success: true,
      data: { patientSourceId: 4512, mrn: 'MF1234' },
    });
  });

  it('should reject a Patient source id that is not a positive integer', () => {
    expect(validateReleaseParkedVisits(-1, null)).toEqual({
      success: false,
      errors: ['patientSourceId must be a positive integer.'],
      status: 400,
    });
  });
});
