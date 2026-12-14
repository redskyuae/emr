import { beforeEach, describe, expect, it, vi } from 'vitest';

import { sourceSyncRepository } from '../../source-sync/repository/source-sync-repository';
import { treatmentSyncRepository } from '../repository/treatment-sync-repository';
import type { TargetSession } from '../schemas/treatment-sync-schema';
import {
  validateLinkPatientSourceVisitSessions,
  validateLinkSourceVisitSessions,
  validateReleaseParkedTreatmentRecords,
  validateTreatmentSessionSync,
  validateTreatmentSync,
} from './treatment-sync-validator';

vi.mock('../../source-sync/repository/source-sync-repository', () => ({
  sourceSyncRepository: { findRemoval: vi.fn() },
}));
vi.mock('../repository/treatment-sync-repository', () => ({
  treatmentSyncRepository: {
    findTreatment: vi.fn(),
    findPatientByMrn: vi.fn(),
    findPlanBySourceId: vi.fn(),
    findTargetSession: vi.fn(),
    findVisitBySourceId: vi.fn(),
    findSessionBySourceId: vi.fn(),
    findPatientIdBySourceId: vi.fn(),
  },
}));

const repo = vi.mocked(treatmentSyncRepository);
const findRemoval = vi.mocked(sourceSyncRepository.findRemoval);
const context = { tenantId: 'tenant-1', timeZone: 'Asia/Kolkata' };
const HASH = 'a'.repeat(64);
const stamp = { sourceId: 77, sourceVersion: 2, sourceHash: HASH };

const treatmentData = {
  patientSourceId: 4512,
  mrn: 'DM1739',
  treatmentCode: 'ABH',
  treatmentName: null,
  totalSessions: 3,
  status: 'InProgress',
  isActive: true,
  assignedAt: '2026-12-11T10:00:00',
};

const sessionData = {
  treatmentSourceId: 77,
  patientSourceId: 4512,
  mrn: 'DM1739',
  visitSourceId: 15834,
  sessionNumber: 2,
  status: 'Completed',
  sessionDate: '2026-12-11T00:00:00',
  startTime: '2026-12-11T10:30:00',
  endTime: '2026-12-11T11:15:00',
  duration: 45,
  isActive: true,
};

const message = (data: unknown, overrides = {}) => ({
  sourceId: 77,
  sourceVersion: 2,
  hash: HASH,
  operation: 'upsert',
  data,
  ...overrides,
});

const plan = {
  id: 9,
  patientId: 80,
  isDeleted: false,
  sourceVersion: 1,
  sourceHash: 'b'.repeat(64),
};

beforeEach(() => {
  vi.resetAllMocks();
});

describe('validateTreatmentSync', () => {
  it('should refuse an invalid message without reading the database', async () => {
    expect(
      await validateTreatmentSync(message({ ...treatmentData, totalSessions: -1 }), context)
    ).toEqual({
      success: false,
      errors: ['totalSessions must not be negative.'],
      status: 400,
    });
    expect(repo.findPlanBySourceId).not.toHaveBeenCalled();
  });

  it('should skip a new treatment with no sessions without looking for its Patient', async () => {
    expect(
      await validateTreatmentSync(message({ ...treatmentData, totalSessions: 0 }), context)
    ).toEqual({
      success: true,
      data: { action: 'skip', tenantId: 'tenant-1', stamp: expect.anything() },
    });
    expect(repo.findPatientIdBySourceId).not.toHaveBeenCalled();
    expect(repo.findPatientByMrn).not.toHaveBeenCalled();
  });

  it('should refuse to empty a plan the EMR already has', async () => {
    repo.findPlanBySourceId.mockResolvedValue(plan);

    expect(
      await validateTreatmentSync(
        message({ ...treatmentData, totalSessions: null }, { sourceVersion: 3 }),
        context
      )
    ).toEqual({
      success: false,
      errors: ['Source treatment 77 has no sessions, but the EMR already has a plan for it.'],
      status: 422,
    });
  });

  it('should create a plan for a new treatment, named from the matched Treatment', async () => {
    repo.findPatientIdBySourceId.mockResolvedValue(80);
    repo.findTreatment.mockResolvedValue({
      id: 5,
      code: 'ABH',
      name: 'Abhyanga',
      sessionStructure: 'SEQUENCED',
      templates: [],
    });

    expect(await validateTreatmentSync(message(treatmentData), context)).toEqual({
      success: true,
      data: {
        action: 'create',
        tenantId: 'tenant-1',
        stamp,
        values: {
          patientId: 80,
          treatmentId: 5,
          treatmentName: 'Abhyanga',
          treatmentCode: 'ABH',
          templates: [],
          totalSessions: 3,
          sessionStructure: 'SEQUENCED',
          statusOverride: null,
          // 10:00 in Kolkata (UTC+5:30).
          assignedAt: new Date('2026-12-11T04:30:00.000Z'),
          sourceVisitId: null,
          assignedVisitId: null,
        },
      },
    });
    expect(repo.findTreatment).toHaveBeenCalledWith('tenant-1', 'ABH', null);
  });

  it('should link the plan to the Visit it was assigned in when the EMR has it', async () => {
    repo.findPatientIdBySourceId.mockResolvedValue(80);
    repo.findTreatment.mockResolvedValue(undefined);
    repo.findVisitBySourceId.mockResolvedValue({ id: 70, patientId: 80 });

    expect(
      await validateTreatmentSync(message({ ...treatmentData, visitSourceId: 15843 }), context)
    ).toMatchObject({
      success: true,
      data: { action: 'create', values: { sourceVisitId: 15843, assignedVisitId: 70 } },
    });
    expect(repo.findVisitBySourceId).toHaveBeenCalledWith('tenant-1', 15843);
  });

  it("should keep the Source Visit unlinked when the EMR lacks it or it is another Patient's", async () => {
    repo.findPatientIdBySourceId.mockResolvedValue(80);
    repo.findTreatment.mockResolvedValue(undefined);

    for (const visit of [undefined, { id: 70, patientId: 81 }]) {
      repo.findVisitBySourceId.mockResolvedValue(visit);

      expect(
        await validateTreatmentSync(message({ ...treatmentData, visitSourceId: 15843 }), context)
      ).toMatchObject({
        success: true,
        data: { values: { sourceVisitId: 15843, assignedVisitId: null } },
      });
    }
  });

  it('should keep the Source name and code, Repeatable, when no Treatment matches, and stop a Stopped plan', async () => {
    repo.findPatientIdBySourceId.mockResolvedValue(undefined);
    repo.findPatientByMrn.mockResolvedValue({ id: 80, sourceId: null });
    repo.findPlanBySourceId.mockResolvedValue(plan);

    const result = await validateTreatmentSync(
      message({
        ...treatmentData,
        treatmentCode: null,
        treatmentName: 'Shirodhara',
        status: 'Stopped',
      }),
      context
    );

    expect(result).toMatchObject({
      success: true,
      data: {
        action: 'update',
        planId: 9,
        values: {
          treatmentId: null,
          treatmentName: 'Shirodhara',
          treatmentCode: 'Shirodhara',
          sessionStructure: 'REPEATABLE',
          statusOverride: 'STOPPED',
        },
        // Parked in its place if a booking stops it, to wait for the Patient's next sync.
        deferred: {
          recordType: 'treatment',
          waitsFor: 'patient',
          waitsForSourceId: 4512,
          mrn: 'DM1739',
        },
      },
    });
    expect(repo.findPatientByMrn).toHaveBeenCalledWith('tenant-1', 'DM1739');
  });

  it('should skip a change no newer than the plan holds', async () => {
    repo.findPlanBySourceId.mockResolvedValue({ ...plan, sourceVersion: 2, sourceHash: HASH });

    expect(await validateTreatmentSync(message(treatmentData), context)).toEqual({
      success: true,
      data: { action: 'skip', tenantId: 'tenant-1', stamp, planId: 9 },
    });
    expect(repo.findPatientIdBySourceId).not.toHaveBeenCalled();
  });

  it('should remove the plan of a removed or inactive treatment, or record the removal', async () => {
    repo.findPlanBySourceId.mockResolvedValueOnce(plan).mockResolvedValueOnce(undefined);

    expect(
      await validateTreatmentSync(message({ ...treatmentData, isActive: false }), context)
    ).toMatchObject({ data: { action: 'remove', planId: 9 } });
    expect(
      await validateTreatmentSync(message(undefined, { operation: 'removed' }), context)
    ).toMatchObject({ data: { action: 'record-removal', stamp } });
  });

  it('should skip an upsert no newer than a recorded removal', async () => {
    findRemoval.mockResolvedValue({ sourceVersion: 2 } as never);

    expect(await validateTreatmentSync(message(treatmentData), context)).toMatchObject({
      data: { action: 'skip' },
    });
    expect(findRemoval).toHaveBeenCalledWith('tenant-1', 'treatment', 77);
  });

  it('should park a treatment whose Patient has not arrived', async () => {
    expect(await validateTreatmentSync(message(treatmentData), context)).toMatchObject({
      success: true,
      data: {
        action: 'park',
        parked: {
          recordType: 'treatment',
          stamp,
          waitsFor: 'patient',
          waitsForSourceId: 4512,
          mrn: 'DM1739',
          message: { sourceId: 77, operation: 'upsert' },
        },
      },
    });
  });

  it('should refuse an MRN that belongs to a Patient synced from another Source Patient', async () => {
    repo.findPatientByMrn.mockResolvedValue({ id: 81, sourceId: 4600 });

    expect(await validateTreatmentSync(message(treatmentData), context)).toEqual({
      success: false,
      errors: [
        'Source treatment 77 names the MRN of a Patient synced from another Source Patient.',
      ],
      status: 422,
    });
  });

  it('should take an MRN match synced from the same Source Patient', async () => {
    repo.findPatientByMrn.mockResolvedValue({ id: 81, sourceId: 4512 });

    expect(await validateTreatmentSync(message(treatmentData), context)).toMatchObject({
      data: { action: 'create', values: { patientId: 81 } },
    });
  });

  it('should refuse a treatment whose plan belongs to another Patient', async () => {
    repo.findPlanBySourceId.mockResolvedValue({ ...plan, patientId: 81 });
    repo.findPatientIdBySourceId.mockResolvedValue(80);

    expect(await validateTreatmentSync(message(treatmentData), context)).toEqual({
      success: false,
      errors: ['Source treatment 77 belongs to another Patient in the EMR.'],
      status: 422,
    });
  });
});

describe('validateTreatmentSessionSync', () => {
  const now = new Date('2026-12-11T06:00:00.000Z');

  function withTarget(overrides: Partial<TargetSession> = {}) {
    repo.findPlanBySourceId.mockResolvedValue(plan);
    repo.findTargetSession.mockResolvedValue({
      id: 33,
      sourceId: null,
      isReserved: false,
      completionStatus: 'PENDING',
      startedVisitId: null,
      ...overrides,
    });
  }

  it('should refuse an invalid message without reading the database', async () => {
    expect(
      await validateTreatmentSessionSync(message({ ...sessionData, sessionNumber: 0 }), context)
    ).toMatchObject({ success: false, status: 400 });
    expect(repo.findSessionBySourceId).not.toHaveBeenCalled();
  });

  it('should complete the numbered session from the Source System, linked to its Visit', async () => {
    withTarget();
    repo.findVisitBySourceId.mockResolvedValue({ id: 70, patientId: 80 });

    expect(await validateTreatmentSessionSync(message(sessionData), context, now)).toEqual({
      success: true,
      data: {
        action: 'write',
        tenantId: 'tenant-1',
        stamp,
        targetId: 33,
        previousId: null,
        displaces: null,
        values: {
          completionStatus: 'COMPLETED',
          completionSource: 'SOURCE_SYNC',
          completedVisitId: 70,
          completedAt: new Date('2026-12-11T05:45:00.000Z'),
          startedVisitId: null,
          startedAt: null,
          durationMinutes: 45,
          sourceVisitId: 15834,
        },
      },
    });
    expect(repo.findTargetSession).toHaveBeenCalledWith('tenant-1', 9, 2);
  });

  it('should complete a session whose Visit the EMR does not have, without a Visit', async () => {
    withTarget();

    expect(await validateTreatmentSessionSync(message(sessionData), context, now)).toMatchObject({
      data: { values: { completionStatus: 'COMPLETED', completedVisitId: null } },
    });
  });

  it('should refuse a Visit of another Patient', async () => {
    withTarget();
    repo.findVisitBySourceId.mockResolvedValue({ id: 70, patientId: 81 });

    expect(await validateTreatmentSessionSync(message(sessionData), context, now)).toEqual({
      success: false,
      errors: ['Source treatment session 77 names a Visit of another Patient.'],
      status: 422,
    });
  });

  it('should start a session in progress in its Visit, and leave one without a Visit pending', async () => {
    withTarget();
    repo.findVisitBySourceId
      .mockResolvedValueOnce({ id: 70, patientId: 80 })
      .mockResolvedValueOnce(undefined);
    const inProgress = message({ ...sessionData, status: 'InProgress' });

    expect(await validateTreatmentSessionSync(inProgress, context, now)).toMatchObject({
      data: {
        values: {
          completionStatus: 'PENDING',
          startedVisitId: 70,
          startedAt: new Date('2026-12-11T05:00:00.000Z'),
        },
      },
    });
    expect(await validateTreatmentSessionSync(inProgress, context, now)).toMatchObject({
      data: { values: { completionStatus: 'PENDING', startedVisitId: null } },
    });
  });

  it.each([
    [{ status: 'Cancelled' }],
    [{ status: 'Scheduled' }],
    [{ status: null }],
    [{ isActive: false }],
  ])('should leave a session pending for %o', async (change) => {
    withTarget();
    repo.findVisitBySourceId.mockResolvedValue({ id: 70, patientId: 80 });

    expect(
      await validateTreatmentSessionSync(message({ ...sessionData, ...change }), context, now)
    ).toMatchObject({
      data: {
        values: { completionStatus: 'PENDING', completedVisitId: null, startedVisitId: null },
      },
    });
  });

  it('should park a session whose treatment or session number has not arrived', async () => {
    repo.findPlanBySourceId.mockResolvedValueOnce(undefined).mockResolvedValueOnce(plan);
    repo.findTargetSession.mockResolvedValue(undefined);

    for (let i = 0; i < 2; i += 1) {
      expect(await validateTreatmentSessionSync(message(sessionData), context)).toMatchObject({
        data: {
          action: 'park',
          parked: { recordType: 'treatment-session', waitsFor: 'treatment', waitsForSourceId: 77 },
        },
      });
    }
  });

  it('should take a session number from a Source session not as far along', async () => {
    withTarget({ sourceId: 502 });
    repo.findVisitBySourceId.mockResolvedValue({ id: 70, patientId: 80 });

    expect(await validateTreatmentSessionSync(message(sessionData), context, now)).toMatchObject({
      success: true,
      data: {
        action: 'write',
        targetId: 33,
        displaces: 502,
        values: { completionStatus: 'COMPLETED' },
      },
    });
  });

  it('should skip a session whose number a Source session as far along holds', async () => {
    withTarget({ sourceId: 502, completionStatus: 'COMPLETED' });

    expect(await validateTreatmentSessionSync(message(sessionData), context, now)).toEqual({
      success: true,
      data: { action: 'skip', tenantId: 'tenant-1', stamp },
    });
  });

  it('should skip a scheduled session whose number a started Source session holds', async () => {
    withTarget({ sourceId: 502, startedVisitId: 70 });

    expect(
      await validateTreatmentSessionSync(
        message({ ...sessionData, status: 'Scheduled' }),
        context,
        now
      )
    ).toMatchObject({ success: true, data: { action: 'skip' } });
  });

  it('should move a Source session synced before, and skip a stale one', async () => {
    repo.findSessionBySourceId
      .mockResolvedValueOnce({
        id: 31,
        patientTreatmentPlanId: 9,
        sessionNumber: 1,
        sourceVersion: 1,
        sourceHash: HASH,
      })
      .mockResolvedValueOnce({
        id: 31,
        patientTreatmentPlanId: 9,
        sessionNumber: 1,
        sourceVersion: 2,
        sourceHash: HASH,
      });
    withTarget({ id: 33, sourceId: null, isReserved: false });

    expect(await validateTreatmentSessionSync(message(sessionData), context)).toMatchObject({
      data: { action: 'write', targetId: 33, previousId: 31 },
    });
    expect(await validateTreatmentSessionSync(message(sessionData), context)).toMatchObject({
      data: { action: 'skip', sessionId: 31 },
    });
  });

  it('should release a removed session, or record the removal of one never synced', async () => {
    repo.findSessionBySourceId
      .mockResolvedValueOnce({
        id: 31,
        patientTreatmentPlanId: 9,
        sessionNumber: 1,
        sourceVersion: 1,
        sourceHash: HASH,
      })
      .mockResolvedValueOnce(undefined);
    const removed = message(undefined, { operation: 'removed' });

    expect(await validateTreatmentSessionSync(removed, context)).toMatchObject({
      data: { action: 'release', sessionId: 31 },
    });
    expect(await validateTreatmentSessionSync(removed, context)).toMatchObject({
      data: { action: 'record-removal' },
    });
  });

  it('should skip an upsert no newer than a recorded removal', async () => {
    findRemoval.mockResolvedValue({ sourceVersion: 3 } as never);

    expect(await validateTreatmentSessionSync(message(sessionData), context)).toMatchObject({
      data: { action: 'skip' },
    });
    expect(findRemoval).toHaveBeenCalledWith('tenant-1', 'treatment-session', 77);
  });
});

describe('validateLinkSourceVisitSessions', () => {
  it('should accept a Source Visit id, and refuse anything else', () => {
    expect(validateLinkSourceVisitSessions({ visitSourceId: 15834 })).toEqual({
      success: true,
      data: { visitSourceId: 15834 },
    });
    expect(validateLinkSourceVisitSessions({ visitSourceId: 0 })).toEqual({
      success: false,
      errors: ['visitSourceId must be a positive integer.'],
      status: 400,
    });
  });
});

describe('validateLinkPatientSourceVisitSessions', () => {
  it('should accept a Source Patient id, and refuse anything else', () => {
    expect(validateLinkPatientSourceVisitSessions({ patientSourceId: 4512 })).toEqual({
      success: true,
      data: { patientSourceId: 4512 },
    });
    expect(validateLinkPatientSourceVisitSessions({ patientSourceId: 0 })).toEqual({
      success: false,
      errors: ['patientSourceId must be a positive integer.'],
      status: 400,
    });
  });
});

describe('validateReleaseParkedTreatmentRecords', () => {
  it('should accept what it waits for, and refuse anything else', () => {
    const input = { waitsFor: 'patient', sourceId: 4512, mrn: null };

    expect(validateReleaseParkedTreatmentRecords(input)).toEqual({ success: true, data: input });
    expect(validateReleaseParkedTreatmentRecords({ ...input, waitsFor: 'visit' })).toMatchObject({
      success: false,
      status: 400,
    });
  });
});
