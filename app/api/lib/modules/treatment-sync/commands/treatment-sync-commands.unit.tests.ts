import { beforeEach, describe, expect, it, vi } from 'vitest';

import { sourceSyncRepository } from '../../source-sync/repository/source-sync-repository';
import { treatmentSyncRepository } from '../repository/treatment-sync-repository';
import type { SyncedPlanValues, SyncedSessionValues } from '../schemas/treatment-sync-schema';
import {
  validateReleaseParkedTreatmentRecords,
  validateTreatmentSessionSync,
  validateTreatmentSync,
} from '../validator/treatment-sync-validator';
import { applyTreatmentSessionSyncCommand } from './apply-treatment-session-sync-command';
import { applyTreatmentSyncCommand } from './apply-treatment-sync-command';
import { releaseParkedTreatmentRecordsCommand } from './release-parked-treatment-records-command';

vi.mock('../validator/treatment-sync-validator', () => ({
  validateTreatmentSync: vi.fn(),
  validateTreatmentSessionSync: vi.fn(),
  validateReleaseParkedTreatmentRecords: vi.fn(),
}));
vi.mock('../../source-sync/repository/source-sync-repository', () => ({
  sourceSyncRepository: { recordRemoval: vi.fn() },
}));
vi.mock('../repository/treatment-sync-repository', () => ({
  treatmentSyncRepository: {
    parkRecord: vi.fn(),
    createSyncedPlan: vi.fn(),
    updateSyncedPlan: vi.fn(),
    removeSyncedPlan: vi.fn(),
    writeSyncedSession: vi.fn(),
    deleteParkedRecord: vi.fn(),
    releaseSyncedSession: vi.fn(),
    findParkedWaitingFor: vi.fn(),
  },
}));

const repo = vi.mocked(treatmentSyncRepository);
const validatePlan = vi.mocked(validateTreatmentSync);
const validateSession = vi.mocked(validateTreatmentSessionSync);
const validateRelease = vi.mocked(validateReleaseParkedTreatmentRecords);
const recordRemoval = vi.mocked(sourceSyncRepository.recordRemoval);
const context = { tenantId: 'tenant-1', timeZone: 'Asia/Kolkata' };
const stamp = { sourceId: 77, sourceVersion: 2, sourceHash: 'a'.repeat(64) };
const planValues = { patientId: 80, totalSessions: 3 } as SyncedPlanValues;
const sessionValues = { completionStatus: 'COMPLETED' } as SyncedSessionValues;
const payload = { sourceId: 77 };

function dbConflict(constraint: string) {
  return Object.assign(new Error('duplicate key'), { code: '23505', constraint });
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

  it('should create a plan and clear an older parked version', async () => {
    validatePlan.mockResolvedValue({
      success: true,
      data: { action: 'create', tenantId: 'tenant-1', stamp, values: planValues },
    });
    repo.createSyncedPlan.mockResolvedValue(9);

    expect(await applyTreatmentSyncCommand(payload, context)).toEqual({
      success: true,
      data: { outcome: 'created', sourceId: 77, planId: 9 },
    });
    expect(repo.createSyncedPlan).toHaveBeenCalledWith('tenant-1', stamp, planValues);
    expect(repo.deleteParkedRecord).toHaveBeenCalledWith('tenant-1', 'treatment', stamp);
  });

  it('should report an update that lost a race as skipped', async () => {
    validatePlan.mockResolvedValue({
      success: true,
      data: { action: 'update', tenantId: 'tenant-1', stamp, planId: 9, values: planValues },
    });
    repo.updateSyncedPlan.mockResolvedValueOnce('updated').mockResolvedValueOnce('stale');

    expect(await applyTreatmentSyncCommand(payload, context)).toMatchObject({
      data: { outcome: 'updated', planId: 9 },
    });
    expect(await applyTreatmentSyncCommand(payload, context)).toMatchObject({
      data: { outcome: 'skipped', planId: 9 },
    });
  });

  it('should refuse fewer sessions than the plan has in use', async () => {
    validatePlan.mockResolvedValue({
      success: true,
      data: { action: 'update', tenantId: 'tenant-1', stamp, planId: 9, values: planValues },
    });
    repo.updateSyncedPlan.mockResolvedValue('sessions-in-use');

    expect(await applyTreatmentSyncCommand(payload, context)).toEqual({
      success: false,
      errors: [
        'Source treatment 77 has fewer sessions than its plan has started, completed or booked.',
      ],
      status: 422,
    });
  });

  it('should park a treatment without clearing the parking table', async () => {
    const parked = {
      recordType: 'treatment' as const,
      stamp,
      waitsFor: 'patient' as const,
      waitsForSourceId: 4512,
      mrn: null,
      message: payload,
    };
    validatePlan.mockResolvedValue({
      success: true,
      data: { action: 'park', tenantId: 'tenant-1', parked },
    });

    expect(await applyTreatmentSyncCommand(payload, context)).toMatchObject({
      data: { outcome: 'parked' },
    });
    expect(repo.parkRecord).toHaveBeenCalledWith('tenant-1', parked);
    expect(repo.deleteParkedRecord).not.toHaveBeenCalled();
  });

  it('should remove a plan, or record the removal of one never stored', async () => {
    validatePlan
      .mockResolvedValueOnce({
        success: true,
        data: { action: 'remove', tenantId: 'tenant-1', stamp, planId: 9 },
      })
      .mockResolvedValueOnce({
        success: true,
        data: { action: 'record-removal', tenantId: 'tenant-1', stamp },
      });
    repo.removeSyncedPlan.mockResolvedValue(true);
    recordRemoval.mockResolvedValue(false);

    expect(await applyTreatmentSyncCommand(payload, context)).toMatchObject({
      data: { outcome: 'removed', planId: 9 },
    });
    expect(await applyTreatmentSyncCommand(payload, context)).toMatchObject({
      data: { outcome: 'skipped', planId: null },
    });
    expect(recordRemoval).toHaveBeenCalledWith('tenant-1', 'treatment', stamp);
  });

  it('should map a concurrent create to a retryable conflict and rethrow anything else', async () => {
    validatePlan.mockResolvedValue({
      success: true,
      data: { action: 'create', tenantId: 'tenant-1', stamp, values: planValues },
    });
    repo.createSyncedPlan
      .mockRejectedValueOnce(dbConflict('patient_treatment_plan_tenant_source_idx'))
      .mockRejectedValueOnce(new Error('connection lost'));

    expect(await applyTreatmentSyncCommand(payload, context)).toEqual({
      success: false,
      errors: ['Source treatment 77 was synced concurrently. Please retry.'],
      status: 409,
    });
    await expect(applyTreatmentSyncCommand(payload, context)).rejects.toThrow('connection lost');
  });
});

describe('applyTreatmentSessionSyncCommand', () => {
  const write = {
    action: 'write' as const,
    tenantId: 'tenant-1',
    stamp,
    targetId: 33,
    previousId: null,
    values: sessionValues,
  };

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
      .mockResolvedValueOnce({ success: true, data: write })
      .mockResolvedValueOnce({ success: true, data: { ...write, previousId: 33 } });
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
      null,
      stamp,
      sessionValues
    );
    expect(repo.deleteParkedRecord).toHaveBeenCalledWith('tenant-1', 'treatment-session', stamp);
  });

  it('should retry a row taken concurrently, and refuse a second session of a plan in one Visit', async () => {
    validateSession.mockResolvedValue({ success: true, data: write });
    repo.writeSyncedSession
      .mockResolvedValueOnce('taken')
      .mockRejectedValueOnce(dbConflict('patient_treatment_plan_session_tenant_source_idx'))
      .mockRejectedValueOnce(
        dbConflict('patient_treatment_plan_session_tenant_plan_started_visit_idx')
      );

    expect(await applyTreatmentSessionSyncCommand(payload, context)).toMatchObject({ status: 409 });
    expect(await applyTreatmentSessionSyncCommand(payload, context)).toMatchObject({ status: 409 });
    expect(await applyTreatmentSessionSyncCommand(payload, context)).toEqual({
      success: false,
      errors: [
        'Source treatment session 77 would start a second session of its plan in one Visit.',
      ],
      status: 422,
    });
  });

  it('should release a removed session and record its removal', async () => {
    validateSession.mockResolvedValue({
      success: true,
      data: { action: 'release', tenantId: 'tenant-1', stamp, sessionId: 33 },
    });
    repo.releaseSyncedSession.mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    expect(await applyTreatmentSessionSyncCommand(payload, context)).toMatchObject({
      data: { outcome: 'removed', sessionId: 33 },
    });
    expect(recordRemoval).toHaveBeenCalledWith('tenant-1', 'treatment-session', stamp);
    expect(await applyTreatmentSessionSyncCommand(payload, context)).toMatchObject({
      data: { outcome: 'skipped' },
    });
    expect(recordRemoval).toHaveBeenCalledTimes(1);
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

  it('should apply the treatments parked for a Patient in order, keeping failures', async () => {
    const input = { waitsFor: 'patient' as const, sourceId: 4512, mrn: 'DM1739' };
    validateRelease.mockReturnValue({ success: true, data: input });
    repo.findParkedWaitingFor.mockResolvedValue([
      { sourceId: 77, message: { m: 1 } },
      { sourceId: 78, message: { m: 2 } },
    ]);
    validatePlan
      .mockResolvedValueOnce({
        success: true,
        data: { action: 'create', tenantId: 'tenant-1', stamp, values: planValues },
      })
      .mockResolvedValueOnce({ success: false, errors: ['bad'], status: 422 });
    repo.createSyncedPlan.mockResolvedValue(9);

    expect(await releaseParkedTreatmentRecordsCommand(input, context)).toEqual({
      success: true,
      data: [
        { sourceId: 77, success: true, outcome: 'created', emrId: 9 },
        { sourceId: 78, success: false, errors: ['bad'], status: 422 },
      ],
    });
    expect(repo.findParkedWaitingFor).toHaveBeenCalledWith('tenant-1', 'patient', 4512, 'DM1739');
    expect(validatePlan.mock.calls.map((call) => call[0])).toEqual([{ m: 1 }, { m: 2 }]);
  });

  it('should apply the sessions parked for a treatment', async () => {
    const input = { waitsFor: 'treatment' as const, sourceId: 77, mrn: null };
    validateRelease.mockReturnValue({ success: true, data: input });
    repo.findParkedWaitingFor.mockResolvedValue([{ sourceId: 501, message: { m: 1 } }]);
    validateSession.mockResolvedValue({
      success: true,
      data: {
        action: 'write',
        tenantId: 'tenant-1',
        stamp,
        targetId: 33,
        previousId: null,
        values: sessionValues,
      },
    });
    repo.writeSyncedSession.mockResolvedValue('updated');

    expect(await releaseParkedTreatmentRecordsCommand(input, context)).toEqual({
      success: true,
      data: [{ sourceId: 501, success: true, outcome: 'created', emrId: 33 }],
    });
  });
});
