import { beforeEach, describe, expect, it, vi } from 'vitest';

import { visitSyncRepository } from '../repository/visit-sync-repository';
import type { SyncedVisitValues } from '../schemas/visit-sync-schema';
import { validateVisitSync } from '../validator/visit-sync-validator';
import { applyVisitSyncCommand } from './apply-visit-sync-command';

vi.mock('../repository/visit-sync-repository', () => ({
  visitSyncRepository: {
    createSyncedVisit: vi.fn(),
    updateSyncedVisit: vi.fn(),
    removeSyncedVisit: vi.fn(),
  },
}));
vi.mock('../validator/visit-sync-validator', () => ({ validateVisitSync: vi.fn() }));

const repo = vi.mocked(visitSyncRepository);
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
    expect(repo.removeSyncedVisit).not.toHaveBeenCalled();
  });

  it('should report a skip without writing', async () => {
    validate.mockResolvedValue({
      success: true,
      data: { action: 'skip', reason: 'stale', sourceId: 901, visitId: 55 },
    });

    expect(await applyVisitSyncCommand({}, context)).toEqual({
      success: true,
      data: { outcome: 'skipped', sourceId: 901, visitId: 55 },
    });
    expect(repo.createSyncedVisit).not.toHaveBeenCalled();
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
        reallocateQueueToken: true,
      },
    });
    repo.updateSyncedVisit.mockResolvedValue(55);

    expect(await applyVisitSyncCommand({}, context)).toEqual({
      success: true,
      data: { outcome: 'updated', sourceId: 901, visitId: 55 },
    });
    expect(repo.updateSyncedVisit).toHaveBeenCalledWith('tenant-1', 55, stamp, values, true);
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
        reallocateQueueToken: false,
      },
    });
    repo.updateSyncedVisit.mockResolvedValue(undefined);

    expect(await applyVisitSyncCommand({}, context)).toEqual({
      success: true,
      data: { outcome: 'skipped', sourceId: 901, visitId: 55 },
    });
  });

  it.each([
    [true, 'removed'],
    [false, 'skipped'],
  ])('should remove a Visit (repository returns %s → %s)', async (removed, outcome) => {
    validate.mockResolvedValue({
      success: true,
      data: { action: 'remove', tenantId: 'tenant-1', stamp, visitId: 55 },
    });
    repo.removeSyncedVisit.mockResolvedValue(removed);

    expect(await applyVisitSyncCommand({}, context)).toEqual({
      success: true,
      data: { outcome, sourceId: 901, visitId: 55 },
    });
    expect(repo.removeSyncedVisit).toHaveBeenCalledWith('tenant-1', 55, stamp);
  });

  it.each([
    ['visit_tenant_source_idx', 'Source Visit 901 was synced concurrently. Please retry.'],
    ['visit_active_patient_idx', 'Source Visit 901 would give its Patient a second Active Visit.'],
    ['visit_tenant_visit_number_idx', 'Visit Number allocation conflicted. Please retry.'],
    ['visit_doctor_day_token_idx', 'Queue Token allocation conflicted. Please retry.'],
    ['visit_unassigned_day_token_idx', 'Queue Token allocation conflicted. Please retry.'],
  ])('should map a %s violation to a conflict', async (constraint, error) => {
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
