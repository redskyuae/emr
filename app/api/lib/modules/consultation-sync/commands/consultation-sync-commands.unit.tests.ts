import { beforeEach, describe, expect, it, vi } from 'vitest';

import { consultationSyncRepository } from '../repository/consultation-sync-repository';
import type { SyncedConsultationValues } from '../schemas/consultation-sync-schema';
import {
  validateConsultationSync,
  validateReleaseParkedConsultations,
  validateReleasePatientParkedConsultations,
} from '../validator/consultation-sync-validator';
import { applyConsultationSyncCommand } from './apply-consultation-sync-command';
import {
  releaseParkedConsultationsCommand,
  releasePatientParkedConsultationsCommand,
} from './release-parked-consultations-command';

vi.mock('../repository/consultation-sync-repository', () => ({
  consultationSyncRepository: {
    parkConsultation: vi.fn(),
    writeSyncedConsultation: vi.fn(),
    deleteSyncedConsultation: vi.fn(),
    deleteParkedConsultation: vi.fn(),
    recordConsultationRemoval: vi.fn(),
    findParkedConsultationsForVisit: vi.fn(),
    findParkedVisitSourceIdsForPatient: vi.fn(),
  },
}));
vi.mock('../validator/consultation-sync-validator', () => ({
  validateConsultationSync: vi.fn(),
  validateReleaseParkedConsultations: vi.fn(),
  validateReleasePatientParkedConsultations: vi.fn(),
}));

const repo = vi.mocked(consultationSyncRepository);
const validate = vi.mocked(validateConsultationSync);
const validateRelease = vi.mocked(validateReleaseParkedConsultations);
const validatePatientRelease = vi.mocked(validateReleasePatientParkedConsultations);
const context = { tenantId: 'tenant-1', timeZone: 'Asia/Dubai' };
const stamp = { sourceId: 14988, sourceVersion: 3, sourceHash: 'a'.repeat(64) };
const values = { visitId: 55, patientId: 7 } as SyncedConsultationValues;
const write = { action: 'write' as const, tenantId: 'tenant-1', stamp, values };

function uniqueViolation(constraint: string) {
  return Object.assign(new Error('duplicate key'), {
    cause: { code: '23505', constraint },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe('applyConsultationSyncCommand', () => {
  it('should validate first and write nothing when validation fails', async () => {
    validate.mockResolvedValue({ success: false, errors: ['bad'], status: 422 });

    expect(await applyConsultationSyncCommand({ any: 'payload' }, context)).toEqual({
      success: false,
      errors: ['bad'],
      status: 422,
    });
    expect(validate).toHaveBeenCalledWith({ any: 'payload' }, context);
    expect(repo.writeSyncedConsultation).not.toHaveBeenCalled();
    expect(repo.deleteSyncedConsultation).not.toHaveBeenCalled();
    expect(repo.parkConsultation).not.toHaveBeenCalled();
    expect(repo.deleteParkedConsultation).not.toHaveBeenCalled();
  });

  it('should report a skip without writing, clearing an older parked version', async () => {
    validate.mockResolvedValue({
      success: true,
      data: { action: 'skip', reason: 'stale', tenantId: 'tenant-1', stamp, noteId: 301 },
    });

    expect(await applyConsultationSyncCommand({}, context)).toEqual({
      success: true,
      data: { outcome: 'skipped', sourceId: 14988, noteId: 301 },
    });
    expect(repo.writeSyncedConsultation).not.toHaveBeenCalled();
    expect(repo.deleteParkedConsultation).toHaveBeenCalledWith('tenant-1', stamp, false);
  });

  it('should write a consultation and report it created', async () => {
    validate.mockResolvedValue({ success: true, data: write });
    repo.writeSyncedConsultation.mockResolvedValue({ result: 'created', noteId: 301 });

    expect(await applyConsultationSyncCommand({}, context)).toEqual({
      success: true,
      data: { outcome: 'created', sourceId: 14988, noteId: 301 },
    });
    expect(repo.writeSyncedConsultation).toHaveBeenCalledWith('tenant-1', stamp, values);
    expect(repo.deleteParkedConsultation).toHaveBeenCalledWith('tenant-1', stamp, false);
  });

  it('should report a write a newer message overtook as skipped', async () => {
    validate.mockResolvedValue({ success: true, data: write });
    repo.writeSyncedConsultation.mockResolvedValue({ result: 'stale', noteId: null });

    expect(await applyConsultationSyncCommand({}, context)).toEqual({
      success: true,
      data: { outcome: 'skipped', sourceId: 14988, noteId: null },
    });
  });

  it('should remove a stored consultation', async () => {
    validate.mockResolvedValue({
      success: true,
      data: { action: 'remove', tenantId: 'tenant-1', stamp, noteId: 301 },
    });
    repo.deleteSyncedConsultation.mockResolvedValue(true);

    expect(await applyConsultationSyncCommand({}, context)).toEqual({
      success: true,
      data: { outcome: 'removed', sourceId: 14988, noteId: 301 },
    });
    expect(repo.deleteSyncedConsultation).toHaveBeenCalledWith('tenant-1', 301, stamp);
    expect(repo.deleteParkedConsultation).toHaveBeenCalledWith('tenant-1', stamp, true);
  });

  it('should record the removal of a consultation the EMR never stored', async () => {
    validate.mockResolvedValue({
      success: true,
      data: { action: 'record-removal', tenantId: 'tenant-1', stamp },
    });
    repo.recordConsultationRemoval.mockResolvedValue({ removed: true, noteId: null });

    expect(await applyConsultationSyncCommand({}, context)).toEqual({
      success: true,
      data: { outcome: 'removed', sourceId: 14988, noteId: null },
    });
    expect(repo.recordConsultationRemoval).toHaveBeenCalledWith('tenant-1', stamp);
    expect(repo.deleteParkedConsultation).toHaveBeenCalledWith('tenant-1', stamp, true);
  });

  it('should report a removal that found a note written meanwhile, or changed nothing', async () => {
    validate.mockResolvedValue({
      success: true,
      data: { action: 'record-removal', tenantId: 'tenant-1', stamp },
    });
    repo.recordConsultationRemoval
      .mockResolvedValueOnce({ removed: true, noteId: 301 })
      .mockResolvedValueOnce({ removed: false, noteId: null });

    expect(await applyConsultationSyncCommand({}, context)).toEqual({
      success: true,
      data: { outcome: 'removed', sourceId: 14988, noteId: 301 },
    });
    expect(await applyConsultationSyncCommand({}, context)).toEqual({
      success: true,
      data: { outcome: 'skipped', sourceId: 14988, noteId: null },
    });
  });

  it('should park a consultation and stop when its Visit is still missing', async () => {
    const parked = { stamp, message: { m: 1 }, visitSourceId: 15074 };
    validate.mockResolvedValue({
      success: true,
      data: { action: 'park', tenantId: 'tenant-1', parked },
    });

    expect(await applyConsultationSyncCommand({ raw: 1 }, context)).toEqual({
      success: true,
      data: { outcome: 'parked', sourceId: 14988, noteId: null },
    });
    expect(repo.parkConsultation).toHaveBeenCalledWith('tenant-1', parked);
    expect(validate).toHaveBeenCalledTimes(2);
    expect(repo.deleteParkedConsultation).not.toHaveBeenCalled();
  });

  it('should apply a parked consultation at once when its Visit arrived meanwhile', async () => {
    const parked = { stamp, message: { m: 1 }, visitSourceId: 15074 };
    validate
      .mockResolvedValueOnce({
        success: true,
        data: { action: 'park', tenantId: 'tenant-1', parked },
      })
      .mockResolvedValueOnce({ success: true, data: write });
    repo.writeSyncedConsultation.mockResolvedValue({ result: 'created', noteId: 301 });

    expect(await applyConsultationSyncCommand({ raw: 1 }, context)).toEqual({
      success: true,
      data: { outcome: 'created', sourceId: 14988, noteId: 301 },
    });
    expect(repo.deleteParkedConsultation).toHaveBeenCalledWith('tenant-1', stamp, false);
  });

  it.each([
    [
      'clinical_note_tenant_source_idx',
      'Source Consultation 14988 was synced concurrently. Please retry.',
    ],
    [
      'visit_diagnosis_tenant_visit_principal_idx',
      'Source Consultation 14988 met a Principal diagnosis added meanwhile. Please retry.',
    ],
  ])('should map a %s conflict to a retryable 409', async (constraint, error) => {
    validate.mockResolvedValue({ success: true, data: write });
    repo.writeSyncedConsultation.mockRejectedValue(uniqueViolation(constraint));

    expect(await applyConsultationSyncCommand({}, context)).toEqual({
      success: false,
      errors: [error],
      status: 409,
    });
  });

  it('should report Visit Diagnoses another consultation added meanwhile as a retryable 409', async () => {
    validate.mockResolvedValue({ success: true, data: write });
    repo.writeSyncedConsultation.mockResolvedValue({ result: 'diagnoses-changed', noteId: null });

    expect(await applyConsultationSyncCommand({}, context)).toEqual({
      success: false,
      errors: [
        'Source Consultation 14988 met Visit Diagnoses added to its Visit meanwhile. Please retry.',
      ],
      status: 409,
    });
    expect(repo.deleteParkedConsultation).not.toHaveBeenCalled();
  });

  it('should report a Visit corrected meanwhile as a retryable 409', async () => {
    validate.mockResolvedValue({ success: true, data: write });
    repo.writeSyncedConsultation.mockResolvedValue({ result: 'visit-changed', noteId: null });

    expect(await applyConsultationSyncCommand({}, context)).toEqual({
      success: false,
      errors: ['Source Consultation 14988 met a change to its Visit meanwhile. Please retry.'],
      status: 409,
    });
    expect(repo.deleteParkedConsultation).not.toHaveBeenCalled();
  });

  it('should rethrow any other database error', async () => {
    validate.mockResolvedValue({ success: true, data: write });
    repo.writeSyncedConsultation.mockRejectedValue(new Error('connection lost'));

    await expect(applyConsultationSyncCommand({}, context)).rejects.toThrow('connection lost');
  });
});

describe('releaseParkedConsultationsCommand', () => {
  it('should validate first and read nothing when validation fails', async () => {
    validateRelease.mockReturnValue({ success: false, errors: ['bad'], status: 400 });

    expect(await releaseParkedConsultationsCommand(0, context)).toEqual({
      success: false,
      errors: ['bad'],
      status: 400,
    });
    expect(repo.findParkedConsultationsForVisit).not.toHaveBeenCalled();
  });

  it('should apply each parked consultation in order and report each result', async () => {
    validateRelease.mockReturnValue({ success: true, data: { visitSourceId: 15074 } });
    repo.findParkedConsultationsForVisit.mockResolvedValue([
      { sourceId: 14988, message: { first: true } },
      { sourceId: 14989, message: { second: true } },
    ]);
    validate
      .mockResolvedValueOnce({ success: true, data: write })
      .mockResolvedValueOnce({ success: false, errors: ['no Doctor'], status: 422 });
    repo.writeSyncedConsultation.mockResolvedValue({ result: 'created', noteId: 301 });

    expect(await releaseParkedConsultationsCommand(15074, context)).toEqual({
      success: true,
      data: [
        {
          sourceId: 14988,
          success: true,
          outcome: { outcome: 'created', sourceId: 14988, noteId: 301 },
        },
        { sourceId: 14989, success: false, errors: ['no Doctor'], status: 422 },
      ],
    });
    expect(repo.findParkedConsultationsForVisit).toHaveBeenCalledWith('tenant-1', 15074);
    expect(validate).toHaveBeenNthCalledWith(1, { first: true }, context);
    expect(validate).toHaveBeenNthCalledWith(2, { second: true }, context);
  });
});

describe('releasePatientParkedConsultationsCommand', () => {
  it('should validate first and read nothing when validation fails', async () => {
    validatePatientRelease.mockReturnValue({ success: false, errors: ['bad'], status: 400 });

    expect(await releasePatientParkedConsultationsCommand(0, context)).toEqual({
      success: false,
      errors: ['bad'],
      status: 400,
    });
    expect(repo.findParkedVisitSourceIdsForPatient).not.toHaveBeenCalled();
  });

  it("should release the consultations parked for each of the Patient's Visits", async () => {
    validatePatientRelease.mockReturnValue({ success: true, data: { patientId: 80 } });
    validateRelease.mockImplementation((visitSourceId) => ({
      success: true,
      data: { visitSourceId: visitSourceId as number },
    }));
    repo.findParkedVisitSourceIdsForPatient.mockResolvedValue([15074, 15075]);
    repo.findParkedConsultationsForVisit
      .mockResolvedValueOnce([{ sourceId: 14988, message: { first: true } }])
      .mockResolvedValueOnce([]);
    validate.mockResolvedValueOnce({ success: true, data: write });
    repo.writeSyncedConsultation.mockResolvedValue({ result: 'created', noteId: 301 });

    expect(await releasePatientParkedConsultationsCommand(80, context)).toEqual({
      success: true,
      data: [
        {
          visitSourceId: 15074,
          released: [
            {
              sourceId: 14988,
              success: true,
              outcome: { outcome: 'created', sourceId: 14988, noteId: 301 },
            },
          ],
        },
        { visitSourceId: 15075, released: [] },
      ],
    });
    expect(repo.findParkedVisitSourceIdsForPatient).toHaveBeenCalledWith('tenant-1', 80);
    expect(repo.findParkedConsultationsForVisit).toHaveBeenCalledWith('tenant-1', 15075);
  });
});
