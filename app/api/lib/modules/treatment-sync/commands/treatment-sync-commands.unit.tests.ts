import { beforeEach, describe, expect, it, vi } from 'vitest';

import { sourceSyncRepository } from '../../source-sync/repository/source-sync-repository';
import { treatmentSyncRepository } from '../repository/treatment-sync-repository';
import type {
  ParkedTreatmentRecord,
  SyncedPlanValues,
  SyncedSessionValues,
  TreatmentSessionSyncPlan,
  TreatmentSyncPlan,
} from '../schemas/treatment-sync-schema';
import {
  validateLinkPatientSourceVisitSessions,
  validateLinkSourceVisitSessions,
  validateReleaseParkedTreatmentRecords,
  validateTreatmentSessionSync,
  validateTreatmentSync,
} from '../validator/treatment-sync-validator';
import { applyTreatmentSessionSyncCommand } from './apply-treatment-session-sync-command';
import { applyTreatmentSyncCommand } from './apply-treatment-sync-command';
import { linkPatientSourceVisitSessionsCommand } from './link-patient-source-visit-sessions-command';
import { linkSourceVisitSessionsCommand } from './link-source-visit-sessions-command';
import { releaseParkedTreatmentRecordsCommand } from './release-parked-treatment-records-command';

vi.mock('../validator/treatment-sync-validator', () => ({
  validateTreatmentSync: vi.fn(),
  validateTreatmentSessionSync: vi.fn(),
  validateLinkSourceVisitSessions: vi.fn(),
  validateReleaseParkedTreatmentRecords: vi.fn(),
  validateLinkPatientSourceVisitSessions: vi.fn(),
}));
vi.mock('../../source-sync/repository/source-sync-repository', () => ({
  sourceSyncRepository: { recordRemoval: vi.fn() },
}));
vi.mock('../repository/treatment-sync-repository', () => ({
  treatmentSyncRepository: {
    parkRecord: vi.fn(),
    createSyncedPlan: vi.fn(),
    updateSyncedPlan: vi.fn(),
    deleteSyncedPlan: vi.fn(),
    writeSyncedSession: vi.fn(),
    deleteParkedRecord: vi.fn(),
    findVisitBySourceId: vi.fn(),
    releaseSyncedSession: vi.fn(),
    findParkedWaitingFor: vi.fn(),
    findPatientIdBySourceId: vi.fn(),
    linkSourceVisitPlans: vi.fn(),
    linkSourceVisitSessions: vi.fn(),
    findUnlinkedSourceVisitIds: vi.fn(),
    findTreatmentsWithParkedSessions: vi.fn(),
  },
}));

const repo = vi.mocked(treatmentSyncRepository);
const validatePlan = vi.mocked(validateTreatmentSync);
const validateSession = vi.mocked(validateTreatmentSessionSync);
const validateRelease = vi.mocked(validateReleaseParkedTreatmentRecords);
const validateLink = vi.mocked(validateLinkSourceVisitSessions);
const validatePatientLink = vi.mocked(validateLinkPatientSourceVisitSessions);
const recordRemoval = vi.mocked(sourceSyncRepository.recordRemoval);
const context = { tenantId: 'tenant-1', timeZone: 'Asia/Kolkata' };
const stamp = { sourceId: 77, sourceVersion: 2, sourceHash: 'a'.repeat(64) };
const planValues = { patientId: 80, totalSessions: 3 } as SyncedPlanValues;
const sessionValues = { completionStatus: 'COMPLETED' } as SyncedSessionValues;
const payload = { sourceId: 77 };

const parked: ParkedTreatmentRecord = {
  recordType: 'treatment',
  stamp,
  waitsFor: 'patient',
  waitsForSourceId: 4512,
  mrn: null,
  message: payload,
};

const ok = <T>(data: T) => ({ success: true as const, data });

const update: TreatmentSyncPlan = {
  action: 'update',
  tenantId: 'tenant-1',
  stamp,
  planId: 9,
  values: planValues,
  deferred: parked,
};

const write: TreatmentSessionSyncPlan = {
  action: 'write',
  tenantId: 'tenant-1',
  stamp,
  targetId: 33,
  previousId: null,
  displaces: null,
  values: sessionValues,
};

// Drizzle wraps the driver error, which carries the Postgres code, in its own query error.
function dbConflict(constraint: string) {
  return new Error('Failed query', {
    cause: Object.assign(new Error('duplicate key'), { code: '23505', constraint }),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe('applyTreatmentSyncCommand', () => {
  it('should return a validation failure without writing', async () => {
    validatePlan.mockResolvedValue({ success: false, errors: ['bad'], status: 400 });

    expect(await applyTreatmentSyncCommand(payload, context)).toEqual({
      success: false,
      errors: ['bad'],
      status: 400,
    });
    expect(validatePlan).toHaveBeenCalledWith(payload, context);
    expect(repo.createSyncedPlan).not.toHaveBeenCalled();
    expect(repo.deleteParkedRecord).not.toHaveBeenCalled();
  });

  it('should create a plan and settle the parked versions it makes obsolete', async () => {
    validatePlan.mockResolvedValue(
      ok({ action: 'create' as const, tenantId: 'tenant-1', stamp, values: planValues })
    );
    repo.createSyncedPlan.mockResolvedValue(9);

    expect(await applyTreatmentSyncCommand(payload, context)).toEqual({
      success: true,
      data: { outcome: 'created', sourceId: 77, planId: 9 },
    });
    expect(repo.createSyncedPlan).toHaveBeenCalledWith('tenant-1', stamp, planValues);
    expect(repo.deleteParkedRecord).toHaveBeenCalledWith('tenant-1', 'treatment', stamp, 'upsert');
  });

  it('should report an update that lost a race as skipped', async () => {
    validatePlan.mockResolvedValue(ok(update));
    repo.updateSyncedPlan.mockResolvedValueOnce('updated').mockResolvedValueOnce('stale');

    expect(await applyTreatmentSyncCommand(payload, context)).toMatchObject({
      data: { outcome: 'updated', planId: 9 },
    });
    expect(await applyTreatmentSyncCommand(payload, context)).toMatchObject({
      data: { outcome: 'skipped', planId: 9 },
    });
  });

  it('should refuse fewer sessions than the plan has in use', async () => {
    validatePlan.mockResolvedValue(ok(update));
    repo.updateSyncedPlan.mockResolvedValue('sessions-in-use');

    expect(await applyTreatmentSyncCommand(payload, context)).toEqual({
      success: false,
      errors: [
        'Source treatment 77 has fewer sessions than its plan has started, completed or synced.',
      ],
      status: 422,
    });
    expect(repo.parkRecord).not.toHaveBeenCalled();
  });

  it('should park a change blocked only by a booking, to be tried again later', async () => {
    validatePlan.mockResolvedValue(ok(update));
    repo.updateSyncedPlan.mockResolvedValue('sessions-booked');

    expect(await applyTreatmentSyncCommand(payload, context)).toEqual({
      success: true,
      data: { outcome: 'parked', sourceId: 77, planId: 9 },
    });
    expect(repo.parkRecord).toHaveBeenCalledWith('tenant-1', parked);
    expect(repo.deleteParkedRecord).not.toHaveBeenCalled();
    expect(validatePlan).toHaveBeenCalledTimes(1);
  });

  it('should park a treatment and keep it parked while its Patient is still missing', async () => {
    validatePlan.mockResolvedValue(ok({ action: 'park' as const, tenantId: 'tenant-1', parked }));

    expect(await applyTreatmentSyncCommand(payload, context)).toMatchObject({
      data: { outcome: 'parked' },
    });
    expect(repo.parkRecord).toHaveBeenCalledWith('tenant-1', parked);
    expect(validatePlan).toHaveBeenCalledTimes(2);
    expect(repo.deleteParkedRecord).not.toHaveBeenCalled();
  });

  it('should apply a parked treatment at once when its Patient arrived while it was parked', async () => {
    validatePlan
      .mockResolvedValueOnce(ok({ action: 'park' as const, tenantId: 'tenant-1', parked }))
      .mockResolvedValueOnce(
        ok({ action: 'create' as const, tenantId: 'tenant-1', stamp, values: planValues })
      );
    repo.createSyncedPlan.mockResolvedValue(9);

    expect(await applyTreatmentSyncCommand(payload, context)).toMatchObject({
      data: { outcome: 'created', planId: 9 },
    });
    expect(repo.deleteParkedRecord).toHaveBeenCalledWith('tenant-1', 'treatment', stamp, 'upsert');
  });

  it('should remove a plan, or record the removal of one never stored, settling parked versions', async () => {
    validatePlan
      .mockResolvedValueOnce(
        ok({ action: 'remove' as const, tenantId: 'tenant-1', stamp, planId: 9 })
      )
      .mockResolvedValueOnce(
        ok({ action: 'record-removal' as const, tenantId: 'tenant-1', stamp })
      );
    repo.deleteSyncedPlan.mockResolvedValue(true);
    recordRemoval.mockResolvedValue(false);

    expect(await applyTreatmentSyncCommand(payload, context)).toMatchObject({
      data: { outcome: 'removed', planId: 9 },
    });
    expect(await applyTreatmentSyncCommand(payload, context)).toMatchObject({
      data: { outcome: 'skipped', planId: null },
    });
    expect(recordRemoval).toHaveBeenCalledWith('tenant-1', 'treatment', stamp);
    expect(repo.deleteParkedRecord).toHaveBeenCalledWith('tenant-1', 'treatment', stamp, 'removal');
  });

  it('should map a concurrent create to a retryable conflict and rethrow anything else', async () => {
    validatePlan.mockResolvedValue(
      ok({ action: 'create' as const, tenantId: 'tenant-1', stamp, values: planValues })
    );
    const unknown = new Error('connection lost');
    repo.createSyncedPlan
      .mockRejectedValueOnce(dbConflict('patient_treatment_plan_tenant_source_idx'))
      .mockRejectedValueOnce(unknown);

    expect(await applyTreatmentSyncCommand(payload, context)).toEqual({
      success: false,
      errors: ['Source treatment 77 was synced concurrently. Please retry.'],
      status: 409,
    });
    await expect(applyTreatmentSyncCommand(payload, context)).rejects.toBe(unknown);
  });
});

describe('applyTreatmentSessionSyncCommand', () => {
  it('should return a validation failure without writing', async () => {
    validateSession.mockResolvedValue({ success: false, errors: ['bad'], status: 422 });

    expect(await applyTreatmentSessionSyncCommand(payload, context)).toMatchObject({
      success: false,
      status: 422,
    });
    expect(repo.writeSyncedSession).not.toHaveBeenCalled();
  });

  it('should write a session as created the first time and updated after', async () => {
    validateSession
      .mockResolvedValueOnce(ok(write))
      .mockResolvedValueOnce(ok({ ...write, previousId: 33 }));
    repo.writeSyncedSession.mockResolvedValue('updated');

    expect(await applyTreatmentSessionSyncCommand(payload, context)).toEqual({
      success: true,
      data: { outcome: 'created', sourceId: 77, sessionId: 33 },
    });
    expect(await applyTreatmentSessionSyncCommand(payload, context)).toMatchObject({
      data: { outcome: 'updated' },
    });
    expect(repo.writeSyncedSession).toHaveBeenCalledWith(
      'tenant-1',
      33,
      stamp,
      sessionValues,
      null
    );
    expect(repo.deleteParkedRecord).toHaveBeenCalledWith(
      'tenant-1',
      'treatment-session',
      stamp,
      'upsert'
    );
  });

  it('should retry a row that changed or a concurrent sync of the same Source session', async () => {
    validateSession.mockResolvedValue(ok(write));
    repo.writeSyncedSession
      .mockResolvedValueOnce('taken')
      .mockRejectedValueOnce(dbConflict('patient_treatment_plan_session_tenant_source_idx'));

    for (let i = 0; i < 2; i += 1) {
      expect(await applyTreatmentSessionSyncCommand(payload, context)).toEqual({
        success: false,
        errors: ['Source treatment session 77 was synced concurrently. Please retry.'],
        status: 409,
      });
    }
  });

  it('should refuse a second session of a plan in one Visit', async () => {
    validateSession.mockResolvedValue(ok(write));
    repo.writeSyncedSession
      .mockResolvedValueOnce('visit-taken')
      .mockRejectedValueOnce(
        dbConflict('patient_treatment_plan_session_tenant_plan_started_visit_idx')
      );

    for (let i = 0; i < 2; i += 1) {
      expect(await applyTreatmentSessionSyncCommand(payload, context)).toEqual({
        success: false,
        errors: ['Source treatment session 77 would give its plan a second session in one Visit.'],
        status: 422,
      });
    }
  });

  it('should rethrow an unknown error', async () => {
    validateSession.mockResolvedValue(ok(write));
    const unknown = new Error('connection lost');
    repo.writeSyncedSession.mockRejectedValue(unknown);

    await expect(applyTreatmentSessionSyncCommand(payload, context)).rejects.toBe(unknown);
    expect(repo.deleteParkedRecord).not.toHaveBeenCalled();
  });

  it('should release a removed session, which records its removal with it', async () => {
    validateSession.mockResolvedValue(
      ok({ action: 'release' as const, tenantId: 'tenant-1', stamp, sessionId: 33 })
    );
    repo.releaseSyncedSession.mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    expect(await applyTreatmentSessionSyncCommand(payload, context)).toMatchObject({
      data: { outcome: 'removed', sessionId: 33 },
    });
    expect(await applyTreatmentSessionSyncCommand(payload, context)).toMatchObject({
      data: { outcome: 'skipped' },
    });
    expect(recordRemoval).not.toHaveBeenCalled();
    expect(repo.deleteParkedRecord).toHaveBeenCalledWith(
      'tenant-1',
      'treatment-session',
      stamp,
      'removal'
    );
  });

  it('should apply a parked session at once when its treatment arrived while it was parked', async () => {
    const parkedSession = { ...parked, recordType: 'treatment-session' as const };
    validateSession
      .mockResolvedValueOnce(
        ok({ action: 'park' as const, tenantId: 'tenant-1', parked: parkedSession })
      )
      .mockResolvedValueOnce(ok(write));
    repo.writeSyncedSession.mockResolvedValue('updated');

    expect(await applyTreatmentSessionSyncCommand(payload, context)).toMatchObject({
      data: { outcome: 'created', sessionId: 33 },
    });
    expect(repo.parkRecord).toHaveBeenCalledWith('tenant-1', parkedSession);
  });
});

describe('releaseParkedTreatmentRecordsCommand', () => {
  it('should refuse invalid input without reading the parking table', async () => {
    validateRelease.mockReturnValue({ success: false, errors: ['bad'], status: 400 });

    expect(
      await releaseParkedTreatmentRecordsCommand(
        { waitsFor: 'patient', sourceId: 0, mrn: null },
        context
      )
    ).toMatchObject({ success: false });
    expect(repo.findParkedWaitingFor).not.toHaveBeenCalled();
  });

  it('should apply the treatments parked for a Patient, then the sessions of its treatments', async () => {
    const input = { waitsFor: 'patient' as const, sourceId: 4512, mrn: 'DM1739' };
    validateRelease.mockReturnValue(ok(input));
    repo.findParkedWaitingFor
      .mockResolvedValueOnce([
        { sourceId: 77, message: { m: 1 } },
        { sourceId: 78, message: { m: 2 } },
      ])
      .mockResolvedValueOnce([{ sourceId: 501, message: { m: 3 } }]);
    validatePlan
      .mockResolvedValueOnce(
        ok({ action: 'create' as const, tenantId: 'tenant-1', stamp, values: planValues })
      )
      .mockResolvedValueOnce({ success: false, errors: ['bad'], status: 422 });
    repo.createSyncedPlan.mockResolvedValue(9);
    repo.findPatientIdBySourceId.mockResolvedValue(80);
    repo.findTreatmentsWithParkedSessions.mockResolvedValue([77]);
    validateSession.mockResolvedValue(ok(write));
    repo.writeSyncedSession.mockResolvedValue('updated');

    expect(await releaseParkedTreatmentRecordsCommand(input, context)).toEqual({
      success: true,
      data: [
        {
          record: 'treatment',
          sourceId: 77,
          releasedBy: 4512,
          success: true,
          outcome: 'created',
          emrId: 9,
        },
        {
          record: 'treatment',
          sourceId: 78,
          releasedBy: 4512,
          success: false,
          errors: ['bad'],
          retryable: false,
        },
        {
          record: 'treatment-session',
          sourceId: 501,
          releasedBy: 77,
          success: true,
          outcome: 'created',
          emrId: 33,
        },
      ],
    });
    expect(repo.findParkedWaitingFor.mock.calls).toEqual([
      ['tenant-1', 'patient', 4512, 'DM1739'],
      ['tenant-1', 'treatment', 77, null],
    ]);
    expect(repo.findTreatmentsWithParkedSessions).toHaveBeenCalledWith('tenant-1', 80);
  });

  it('should keep the treatments applied before one that throws, and still release their sessions', async () => {
    const input = { waitsFor: 'patient' as const, sourceId: 4512, mrn: null };
    validateRelease.mockReturnValue(ok(input));
    repo.findParkedWaitingFor
      .mockResolvedValueOnce([
        { sourceId: 77, message: { m: 1 } },
        { sourceId: 78, message: { m: 2 } },
      ])
      .mockResolvedValueOnce([{ sourceId: 501, message: { m: 3 } }]);
    validatePlan
      .mockResolvedValueOnce(
        ok({ action: 'create' as const, tenantId: 'tenant-1', stamp, values: planValues })
      )
      .mockRejectedValueOnce(dbConflict('some_other_idx'));
    repo.createSyncedPlan.mockResolvedValue(9);
    repo.findPatientIdBySourceId.mockResolvedValue(80);
    repo.findTreatmentsWithParkedSessions.mockResolvedValue([77]);
    validateSession.mockRejectedValue(new Error('connection lost'));

    const released = await releaseParkedTreatmentRecordsCommand(input, context);

    expect(released).toMatchObject({
      success: true,
      data: [
        { record: 'treatment', sourceId: 77, success: true, outcome: 'created' },
        {
          record: 'treatment',
          sourceId: 78,
          success: false,
          retryable: true,
          errors: ['Database error 23505 on some_other_idx.'],
        },
        {
          record: 'treatment-session',
          sourceId: 501,
          releasedBy: 77,
          success: false,
          retryable: true,
          errors: ['Unexpected Error.'],
        },
      ],
    });
  });

  it('should apply the sessions parked for a treatment, retrying a conflict later', async () => {
    const input = { waitsFor: 'treatment' as const, sourceId: 77, mrn: null };
    validateRelease.mockReturnValue(ok(input));
    repo.findParkedWaitingFor.mockResolvedValue([
      { sourceId: 501, message: { m: 1 } },
      { sourceId: 502, message: { m: 2 } },
    ]);
    validateSession.mockResolvedValue(ok(write));
    repo.writeSyncedSession.mockResolvedValueOnce('updated').mockResolvedValueOnce('taken');

    expect(await releaseParkedTreatmentRecordsCommand(input, context)).toMatchObject({
      success: true,
      data: [
        { record: 'treatment-session', sourceId: 501, releasedBy: 77, success: true, emrId: 33 },
        { record: 'treatment-session', sourceId: 502, success: false, retryable: true },
      ],
    });
    expect(repo.findTreatmentsWithParkedSessions).not.toHaveBeenCalled();
  });
});

describe('linkSourceVisitSessionsCommand', () => {
  it('should refuse invalid input without reading Visits', async () => {
    validateLink.mockReturnValue({ success: false, errors: ['bad'], status: 400 });

    expect(await linkSourceVisitSessionsCommand({ visitSourceId: 0 }, context)).toMatchObject({
      success: false,
    });
    expect(repo.findVisitBySourceId).not.toHaveBeenCalled();
  });

  it('should link the plans assigned and sessions completed in a Visit the EMR now has', async () => {
    validateLink.mockReturnValue(ok({ visitSourceId: 15834 }));
    repo.findVisitBySourceId.mockResolvedValueOnce({ id: 70, patientId: 80 });
    repo.linkSourceVisitSessions.mockResolvedValue([501]);

    expect(await linkSourceVisitSessionsCommand({ visitSourceId: 15834 }, context)).toEqual({
      success: true,
      data: [501],
    });
    expect(repo.linkSourceVisitSessions).toHaveBeenCalledWith('tenant-1', 15834, {
      id: 70,
      patientId: 80,
    });
    expect(repo.linkSourceVisitPlans).toHaveBeenCalledWith('tenant-1', 15834, {
      id: 70,
      patientId: 80,
    });
  });

  it('should link nothing for a Visit the EMR does not have', async () => {
    validateLink.mockReturnValue(ok({ visitSourceId: 15834 }));

    expect(await linkSourceVisitSessionsCommand({ visitSourceId: 15834 }, context)).toEqual({
      success: true,
      data: [],
    });
    expect(repo.linkSourceVisitSessions).not.toHaveBeenCalled();
    expect(repo.linkSourceVisitPlans).not.toHaveBeenCalled();
  });
});

describe('linkPatientSourceVisitSessionsCommand', () => {
  it('should refuse invalid input without reading the Patient', async () => {
    validatePatientLink.mockReturnValue({ success: false, errors: ['bad'], status: 400 });

    expect(
      await linkPatientSourceVisitSessionsCommand({ patientSourceId: 0 }, context)
    ).toMatchObject({ success: false });
    expect(repo.findPatientIdBySourceId).not.toHaveBeenCalled();
  });

  it('should link nothing for a Patient the EMR does not have', async () => {
    validatePatientLink.mockReturnValue(ok({ patientSourceId: 4512 }));

    expect(await linkPatientSourceVisitSessionsCommand({ patientSourceId: 4512 }, context)).toEqual(
      { success: true, data: [] }
    );
    expect(repo.findUnlinkedSourceVisitIds).not.toHaveBeenCalled();
  });

  it("should link each of the Patient's unlinked sessions to the Visit the EMR now has", async () => {
    validatePatientLink.mockReturnValue(ok({ patientSourceId: 4512 }));
    repo.findPatientIdBySourceId.mockResolvedValue(80);
    repo.findUnlinkedSourceVisitIds.mockResolvedValue([901, 902, 903]);
    repo.findVisitBySourceId
      .mockResolvedValueOnce({ id: 70, patientId: 80 })
      .mockResolvedValueOnce({ id: 71, patientId: 80 })
      .mockResolvedValueOnce(undefined);
    repo.linkSourceVisitSessions.mockResolvedValueOnce([501, 502]).mockResolvedValueOnce([]);

    expect(await linkPatientSourceVisitSessionsCommand({ patientSourceId: 4512 }, context)).toEqual(
      { success: true, data: [{ visitSourceId: 901, sessionSourceIds: [501, 502] }] }
    );
    expect(repo.findUnlinkedSourceVisitIds).toHaveBeenCalledWith('tenant-1', 80);
    expect(repo.linkSourceVisitSessions).toHaveBeenCalledTimes(2);
    expect(repo.linkSourceVisitPlans).toHaveBeenCalledTimes(2);
    expect(repo.linkSourceVisitPlans).toHaveBeenCalledWith('tenant-1', 902, {
      id: 71,
      patientId: 80,
    });
    expect(repo.linkSourceVisitSessions).toHaveBeenCalledWith('tenant-1', 901, {
      id: 70,
      patientId: 80,
    });
  });
});
