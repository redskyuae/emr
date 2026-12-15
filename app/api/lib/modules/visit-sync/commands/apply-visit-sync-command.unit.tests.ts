import { beforeEach, describe, expect, it, vi } from 'vitest';

import { sourceSyncRepository } from '../../source-sync/repository/source-sync-repository';
import { visitSyncRepository } from '../repository/visit-sync-repository';
import type { SyncedVisitValues } from '../schemas/visit-sync-schema';
import { validateVisitSync } from '../validator/visit-sync-validator';
import { applyVisitSyncCommand } from './apply-visit-sync-command';

vi.mock('../repository/visit-sync-repository', () => ({
  visitSyncRepository: {
    parkVisit: vi.fn(),
    deleteParkedVisit: vi.fn(),
    createSyncedVisit: vi.fn(),
    updateSyncedVisit: vi.fn(),
    deleteSyncedVisit: vi.fn(),
  },
}));
vi.mock('../../source-sync/repository/source-sync-repository', () => ({
  sourceSyncRepository: { findRemoval: vi.fn(), recordRemoval: vi.fn() },
}));
vi.mock('../validator/visit-sync-validator', () => ({ validateVisitSync: vi.fn() }));

const repo = vi.mocked(visitSyncRepository);
const sourceSync = vi.mocked(sourceSyncRepository);
const validate = vi.mocked(validateVisitSync);
const context = { tenantId: 'tenant-1', timeZone: 'Asia/Dubai' };
const stamp = { sourceId: 901, sourceVersion: 3, sourceHash: 'a'.repeat(64) };
const values = { status: 'CHECKED_IN', patientId: 7 } as SyncedVisitValues;

function uniqueViolation(constraint: string) {
  return Object.assign(new Error('duplicate key'), {
    cause: { code: '23505', constraint },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe('applyVisitSyncCommand', () => {
  it('should validate first and write nothing when validation fails', async () => {
    validate.mockResolvedValue({ success: false, errors: ['bad'], status: 422 });

    expect(await applyVisitSyncCommand({ any: 'payload' }, context)).toEqual({
      success: false,
      errors: ['bad'],
      status: 422,
    });
    expect(validate).toHaveBeenCalledWith({ any: 'payload' }, context);
    expect(repo.createSyncedVisit).not.toHaveBeenCalled();
    expect(repo.updateSyncedVisit).not.toHaveBeenCalled();
    expect(repo.deleteSyncedVisit).not.toHaveBeenCalled();
    expect(repo.parkVisit).not.toHaveBeenCalled();
    expect(repo.deleteParkedVisit).not.toHaveBeenCalled();
  });

  it('should report a skip without writing, clearing an older parked version', async () => {
    validate.mockResolvedValue({
      success: true,
      data: { action: 'skip', reason: 'stale', tenantId: 'tenant-1', stamp, visitId: 55 },
    });

    expect(await applyVisitSyncCommand({}, context)).toEqual({
      success: true,
      data: { outcome: 'skipped', sourceId: 901, visitId: 55 },
    });
    expect(repo.createSyncedVisit).not.toHaveBeenCalled();
    expect(repo.deleteParkedVisit).toHaveBeenCalledWith('tenant-1', stamp);
  });

  it('should park a Source Visit whose Patient has not arrived, keeping it parked', async () => {
    const parked = { stamp, mrn: 'MF1234', message: { sourceId: 901 }, patientSourceId: 4512 };
    validate.mockResolvedValue({
      success: true,
      data: { action: 'park', tenantId: 'tenant-1', parked },
    });

    expect(await applyVisitSyncCommand({}, context)).toEqual({
      success: true,
      data: { outcome: 'parked', sourceId: 901, visitId: null },
    });
    expect(repo.parkVisit).toHaveBeenCalledWith('tenant-1', parked);
    expect(validate).toHaveBeenCalledTimes(2);
    expect(repo.deleteParkedVisit).not.toHaveBeenCalled();
    expect(repo.createSyncedVisit).not.toHaveBeenCalled();
  });

  it('should apply a parked Visit at once when its Patient arrived while it was parked', async () => {
    const parked = { stamp, mrn: 'MF1234', message: { sourceId: 901 }, patientSourceId: 4512 };
    validate
      .mockResolvedValueOnce({
        success: true,
        data: { action: 'park', tenantId: 'tenant-1', parked },
      })
      .mockResolvedValueOnce({
        success: true,
        data: { action: 'create', tenantId: 'tenant-1', stamp, values },
      });
    repo.createSyncedVisit.mockResolvedValue(70);

    expect(await applyVisitSyncCommand({ sourceId: 901 }, context)).toEqual({
      success: true,
      data: { outcome: 'created', sourceId: 901, visitId: 70 },
    });
    expect(repo.parkVisit).toHaveBeenCalledWith('tenant-1', parked);
    expect(validate).toHaveBeenLastCalledWith({ sourceId: 901 }, context);
    expect(repo.createSyncedVisit).toHaveBeenCalledWith('tenant-1', stamp, values);
    // The parked copy is settled by the Visit it became.
    expect(repo.deleteParkedVisit).toHaveBeenCalledWith('tenant-1', stamp);
  });

  it('should create a new Visit', async () => {
    validate.mockResolvedValue({
      success: true,
      data: { action: 'create', tenantId: 'tenant-1', stamp, values },
    });
    repo.createSyncedVisit.mockResolvedValue(70);

    expect(await applyVisitSyncCommand({}, context)).toEqual({
      success: true,
      data: { outcome: 'created', sourceId: 901, visitId: 70 },
    });
    expect(repo.createSyncedVisit).toHaveBeenCalledWith('tenant-1', stamp, values);
    expect(repo.deleteParkedVisit).toHaveBeenCalledWith('tenant-1', stamp);
  });

  it('should update a known Visit', async () => {
    validate.mockResolvedValue({
      success: true,
      data: {
        action: 'update',
        tenantId: 'tenant-1',
        stamp,
        visitId: 55,
        values,
        expectedStatus: 'CHECKED_IN',
        reallocateQueueToken: true,
      },
    });
    repo.updateSyncedVisit.mockResolvedValue('updated');

    expect(await applyVisitSyncCommand({}, context)).toEqual({
      success: true,
      data: { outcome: 'updated', sourceId: 901, visitId: 55 },
    });
    expect(repo.updateSyncedVisit).toHaveBeenCalledWith(
      'tenant-1',
      55,
      stamp,
      values,
      'CHECKED_IN',
      true
    );
  });

  it('should report a skip when a newer message landed before the update', async () => {
    validate.mockResolvedValue({
      success: true,
      data: {
        action: 'update',
        tenantId: 'tenant-1',
        stamp,
        visitId: 55,
        values,
        expectedStatus: 'CHECKED_IN',
        reallocateQueueToken: false,
      },
    });
    repo.updateSyncedVisit.mockResolvedValue('stale');

    expect(await applyVisitSyncCommand({}, context)).toEqual({
      success: true,
      data: { outcome: 'skipped', sourceId: 901, visitId: 55 },
    });
  });

  it('should ask for a retry, keeping the parked copy, when the EMR moved the Visit on', async () => {
    validate.mockResolvedValue({
      success: true,
      data: {
        action: 'update',
        tenantId: 'tenant-1',
        stamp,
        visitId: 55,
        values,
        expectedStatus: 'CHECKED_IN',
        reallocateQueueToken: false,
      },
    });
    repo.updateSyncedVisit.mockResolvedValue('status-changed');

    expect(await applyVisitSyncCommand({}, context)).toEqual({
      success: false,
      status: 409,
      errors: ['Visit for Source Visit 901 changed while it was synced. Please retry.'],
    });
    expect(repo.deleteParkedVisit).not.toHaveBeenCalled();
  });

  it.each([
    [true, 'removed'],
    [false, 'skipped'],
  ])(
    'should record the removal of a Source Visit the EMR never stored and drop its parked copy (recorded %s → %s)',
    async (recorded, outcome) => {
      validate.mockResolvedValue({
        success: true,
        data: { action: 'record-removal', tenantId: 'tenant-1', stamp },
      });
      sourceSync.recordRemoval.mockResolvedValue(recorded);

      expect(await applyVisitSyncCommand({}, context)).toEqual({
        success: true,
        data: { outcome, sourceId: 901, visitId: null },
      });
      expect(sourceSync.recordRemoval).toHaveBeenCalledWith('tenant-1', 'visit', stamp);
      expect(repo.deleteParkedVisit).toHaveBeenCalledWith('tenant-1', stamp);
    }
  );

  it.each([
    [true, 'removed'],
    [false, 'skipped'],
  ])('should remove a Visit (repository returns %s → %s)', async (removed, outcome) => {
    validate.mockResolvedValue({
      success: true,
      data: { action: 'remove', tenantId: 'tenant-1', stamp, visitId: 55 },
    });
    repo.deleteSyncedVisit.mockResolvedValue(removed);

    expect(await applyVisitSyncCommand({}, context)).toEqual({
      success: true,
      data: { outcome, sourceId: 901, visitId: 55 },
    });
    expect(repo.deleteSyncedVisit).toHaveBeenCalledWith('tenant-1', 55, stamp);
  });

  it('should map a second Active Visit to a permanent unprocessable failure', async () => {
    validate.mockResolvedValue({
      success: true,
      data: { action: 'create', tenantId: 'tenant-1', stamp, values },
    });
    repo.createSyncedVisit.mockRejectedValue(uniqueViolation('visit_active_patient_idx'));

    expect(await applyVisitSyncCommand({}, context)).toEqual({
      success: false,
      errors: ['Source Visit 901 would give its Patient a second Active Visit.'],
      status: 422,
    });
  });

  it.each([
    ['visit_tenant_source_idx', 'Source Visit 901 was synced concurrently. Please retry.'],
    ['visit_tenant_visit_number_idx', 'Visit Number allocation conflicted. Please retry.'],
    ['visit_doctor_day_token_idx', 'Queue Token allocation conflicted. Please retry.'],
    ['visit_unassigned_day_token_idx', 'Queue Token allocation conflicted. Please retry.'],
  ])('should map a %s violation to a retryable conflict', async (constraint, error) => {
    validate.mockResolvedValue({
      success: true,
      data: { action: 'create', tenantId: 'tenant-1', stamp, values },
    });
    repo.createSyncedVisit.mockRejectedValue(uniqueViolation(constraint));

    expect(await applyVisitSyncCommand({}, context)).toEqual({
      success: false,
      errors: [error],
      status: 409,
    });
  });

  it('should rethrow an unexpected database error', async () => {
    validate.mockResolvedValue({
      success: true,
      data: { action: 'create', tenantId: 'tenant-1', stamp, values },
    });
    repo.createSyncedVisit.mockRejectedValue(new Error('connection lost'));

    await expect(applyVisitSyncCommand({}, context)).rejects.toThrow('connection lost');
  });
});
