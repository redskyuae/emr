import { beforeEach, describe, expect, it, vi } from 'vitest';

import { visitSyncRepository } from '../repository/visit-sync-repository';
import type { SyncedVisit } from '../schemas/visit-sync-schema';
import { validateVisitSync } from './visit-sync-validator';

vi.mock('../repository/visit-sync-repository', () => ({
  visitSyncRepository: {
    findVisitBySourceId: vi.fn(),
    findPatientIdByMrn: vi.fn(),
    findDoctorIdByRegistrationNumber: vi.fn(),
    findVisitTypeByCodeOrName: vi.fn(),
    findAdmitSourceIdByCodeOrName: vi.fn(),
  },
}));

const repo = vi.mocked(visitSyncRepository);
const context = { tenantId: 'tenant-1', timeZone: 'Asia/Dubai' };
const NOW = new Date('2026-12-08T12:00:00.000Z');
const HASH = 'a'.repeat(64);
const OTHER_HASH = 'b'.repeat(64);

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
  repo.findPatientIdByMrn.mockResolvedValue(7);
  repo.findDoctorIdByRegistrationNumber.mockResolvedValue(3);
  repo.findVisitTypeByCodeOrName.mockResolvedValue({ id: 11, code: 'FUP' });
  repo.findAdmitSourceIdByCodeOrName.mockResolvedValue(4);
});

describe('validateVisitSync', () => {
  it('should reject an invalid message without reading the database', async () => {
    const result = await validateVisitSync({ sourceId: 'x' }, context, NOW);

    expect(result).toMatchObject({ success: false, status: 400 });
    expect(repo.findVisitBySourceId).not.toHaveBeenCalled();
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
    expect(repo.findPatientIdByMrn).toHaveBeenCalledWith('tenant-1', 'DH-1042');
    expect(repo.findDoctorIdByRegistrationNumber).toHaveBeenCalledWith('tenant-1', 'GA3674');
    expect(repo.findVisitTypeByCodeOrName).toHaveBeenCalledWith('tenant-1', 'Follow Up');
    expect(repo.findAdmitSourceIdByCodeOrName).toHaveBeenCalledWith('tenant-1', 'Walk-in');
  });

  it('should skip a message older than the stored Source Visit', async () => {
    repo.findVisitBySourceId.mockResolvedValue(existingVisit({ sourceVersion: 4 }));

    expect(await validateVisitSync(message(), context, NOW)).toEqual({
      success: true,
      data: { action: 'skip', reason: 'stale', sourceId: 901, visitId: 55 },
    });
    expect(repo.findPatientIdByMrn).not.toHaveBeenCalled();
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
      data: { action: 'update', visitId: 55, reallocateQueueToken: false },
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

  it('should reject a Source Visit whose Patient is not found', async () => {
    repo.findPatientIdByMrn.mockResolvedValue(undefined);

    expect(await validateVisitSync(message(), context, NOW)).toEqual({
      success: false,
      status: 422,
      errors: ['No Patient matches source Patient 4512.'],
    });
  });

  it('should reject a Source Visit with no MRN or visitDate before any lookup', async () => {
    const data = sourceVisit({ mrn: null, visitDate: null });

    expect(await validateVisitSync(message({ data }), context, NOW)).toEqual({
      success: false,
      status: 422,
      errors: [
        'Source Visit 901 has no visitDate.',
        'Source Visit 901 has no MRN to match a Patient.',
      ],
    });
    expect(repo.findPatientIdByMrn).not.toHaveBeenCalled();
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
    expect(repo.findPatientIdByMrn).not.toHaveBeenCalled();
  });

  it('should skip removing a Source Visit the EMR never received', async () => {
    expect(
      await validateVisitSync(message({ operation: 'removed', data: undefined }), context, NOW)
    ).toEqual({ success: true, data: { action: 'skip', reason: 'not-found', sourceId: 901 } });
  });
});
