import { beforeEach, describe, expect, it, vi } from 'vitest';

import { sourceSyncRepository } from '../../source-sync/repository/source-sync-repository';
import { patientSyncRepository } from '../repository/patient-sync-repository';
import type { SyncedPatientValues } from '../schemas/patient-sync-schema';
import { validatePatientSync } from '../validator/patient-sync-validator';
import { applyPatientSyncCommand } from './apply-patient-sync-command';

vi.mock('../repository/patient-sync-repository', () => ({
  patientSyncRepository: {
    createSyncedPatient: vi.fn(),
    updateSyncedPatient: vi.fn(),
    deleteSyncedPatient: vi.fn(),
  },
}));
vi.mock('../../source-sync/repository/source-sync-repository', () => ({
  sourceSyncRepository: { findRemoval: vi.fn(), recordRemoval: vi.fn() },
}));
vi.mock('../validator/patient-sync-validator', () => ({ validatePatientSync: vi.fn() }));

const repo = vi.mocked(patientSyncRepository);
const sourceSync = vi.mocked(sourceSyncRepository);
const validate = vi.mocked(validatePatientSync);
const context = { tenantId: 'tenant-1', timeZone: 'Asia/Dubai' };
const stamp = { sourceId: 4512, sourceVersion: 3, sourceHash: 'a'.repeat(64) };
const values = { mrn: 'MF1234', firstName: 'Asha' } as SyncedPatientValues;

function uniqueViolation(constraint: string) {
  return Object.assign(new Error('duplicate key'), { cause: { code: '23505', constraint } });
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe('applyPatientSyncCommand', () => {
  it('should validate first and write nothing when validation fails', async () => {
    validate.mockResolvedValue({ success: false, errors: ['bad'], status: 422 });

    expect(await applyPatientSyncCommand({ any: 'payload' }, context)).toEqual({
      success: false,
      errors: ['bad'],
      status: 422,
    });
    expect(validate).toHaveBeenCalledWith({ any: 'payload' }, context);
    expect(repo.createSyncedPatient).not.toHaveBeenCalled();
    expect(repo.updateSyncedPatient).not.toHaveBeenCalled();
    expect(repo.deleteSyncedPatient).not.toHaveBeenCalled();
  });

  it('should report a skip, with the stored MRN, without writing', async () => {
    validate.mockResolvedValue({
      success: true,
      data: {
        action: 'skip',
        reason: 'stale',
        tenantId: 'tenant-1',
        stamp,
        patientId: 70,
        mrn: 'MF1234',
      },
    });

    expect(await applyPatientSyncCommand({}, context)).toEqual({
      success: true,
      data: { outcome: 'skipped', sourceId: 4512, patientId: 70, mrn: 'MF1234' },
    });
    expect(repo.createSyncedPatient).not.toHaveBeenCalled();
  });

  it('should report a skip with no MRN when no Patient exists', async () => {
    validate.mockResolvedValue({
      success: true,
      data: { action: 'skip', reason: 'stale', tenantId: 'tenant-1', stamp },
    });

    expect(await applyPatientSyncCommand({}, context)).toEqual({
      success: true,
      data: { outcome: 'skipped', sourceId: 4512, patientId: null, mrn: null },
    });
  });

  it.each([
    [true, 'removed'],
    [false, 'skipped'],
  ])(
    'should record the removal of a Source Patient the EMR never stored (recorded %s → %s)',
    async (recorded, outcome) => {
      validate.mockResolvedValue({
        success: true,
        data: { action: 'record-removal', tenantId: 'tenant-1', stamp },
      });
      sourceSync.recordRemoval.mockResolvedValue(recorded);

      expect(await applyPatientSyncCommand({}, context)).toEqual({
        success: true,
        data: { outcome, sourceId: 4512, patientId: null, mrn: null },
      });
      expect(sourceSync.recordRemoval).toHaveBeenCalledWith('tenant-1', 'patient', stamp);
      expect(repo.deleteSyncedPatient).not.toHaveBeenCalled();
    }
  );

  it('should create a new Patient and report its MRN', async () => {
    validate.mockResolvedValue({
      success: true,
      data: { action: 'create', tenantId: 'tenant-1', stamp, values },
    });
    repo.createSyncedPatient.mockResolvedValue(70);

    expect(await applyPatientSyncCommand({}, context)).toEqual({
      success: true,
      data: { outcome: 'created', sourceId: 4512, patientId: 70, mrn: 'MF1234' },
    });
    expect(repo.createSyncedPatient).toHaveBeenCalledWith('tenant-1', stamp, values);
  });

  it.each([
    [70, { outcome: 'updated', sourceId: 4512, patientId: 70, mrn: 'MF1234' }],
    [undefined, { outcome: 'skipped', sourceId: 4512, patientId: 70, mrn: null }],
  ])('should update a known Patient (repository returns %s)', async (updated, outcome) => {
    validate.mockResolvedValue({
      success: true,
      data: { action: 'update', tenantId: 'tenant-1', stamp, patientId: 70, values },
    });
    repo.updateSyncedPatient.mockResolvedValue(updated);

    expect(await applyPatientSyncCommand({}, context)).toEqual({ success: true, data: outcome });
    expect(repo.updateSyncedPatient).toHaveBeenCalledWith('tenant-1', 70, stamp, values);
  });

  it.each([
    [true, 'removed'],
    [false, 'skipped'],
  ])('should remove a Patient (repository returns %s → %s)', async (removed, outcome) => {
    validate.mockResolvedValue({
      success: true,
      data: { action: 'remove', tenantId: 'tenant-1', stamp, patientId: 70 },
    });
    repo.deleteSyncedPatient.mockResolvedValue(removed);

    expect(await applyPatientSyncCommand({}, context)).toEqual({
      success: true,
      data: { outcome, sourceId: 4512, patientId: 70, mrn: null },
    });
  });

  it.each([
    [
      'patient_tenant_source_idx',
      409,
      'Source Patient 4512 was synced concurrently. Please retry.',
    ],
    [
      'patient_tenant_mrn_idx',
      422,
      'Source Patient 4512 has an MRN that belongs to another Patient.',
    ],
    [
      'patient_tenant_emirates_id_idx',
      422,
      'Source Patient 4512 has an Emirates ID that belongs to another Patient.',
    ],
  ])('should map a %s violation to a %s', async (constraint, status, error) => {
    validate.mockResolvedValue({
      success: true,
      data: { action: 'create', tenantId: 'tenant-1', stamp, values },
    });
    repo.createSyncedPatient.mockRejectedValue(uniqueViolation(constraint));

    expect(await applyPatientSyncCommand({}, context)).toEqual({
      success: false,
      errors: [error],
      status,
    });
  });

  it('should validate again and take over a Patient registered under the MRN meanwhile', async () => {
    validate
      .mockResolvedValueOnce({
        success: true,
        data: { action: 'create', tenantId: 'tenant-1', stamp, values },
      })
      .mockResolvedValueOnce({
        success: true,
        data: { action: 'update', tenantId: 'tenant-1', stamp, patientId: 70, values },
      });
    repo.createSyncedPatient.mockRejectedValue(uniqueViolation('patient_tenant_mrn_idx'));
    repo.updateSyncedPatient.mockResolvedValue(70);

    expect(await applyPatientSyncCommand({}, context)).toEqual({
      success: true,
      data: { outcome: 'updated', sourceId: 4512, patientId: 70, mrn: 'MF1234' },
    });
    expect(validate).toHaveBeenCalledTimes(2);
  });

  it('should refuse an MRN that still conflicts after validating again', async () => {
    validate.mockResolvedValue({
      success: true,
      data: { action: 'create', tenantId: 'tenant-1', stamp, values },
    });
    repo.createSyncedPatient.mockRejectedValue(uniqueViolation('patient_tenant_mrn_idx'));

    expect(await applyPatientSyncCommand({}, context)).toMatchObject({ status: 422 });
    expect(validate).toHaveBeenCalledTimes(2);
    expect(repo.createSyncedPatient).toHaveBeenCalledTimes(2);
  });

  it('should rethrow an unexpected database error', async () => {
    validate.mockResolvedValue({
      success: true,
      data: { action: 'create', tenantId: 'tenant-1', stamp, values },
    });
    repo.createSyncedPatient.mockRejectedValue(new Error('connection lost'));

    await expect(applyPatientSyncCommand({}, context)).rejects.toThrow('connection lost');
  });
});
