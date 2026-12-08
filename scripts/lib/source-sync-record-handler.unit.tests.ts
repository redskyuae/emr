import { beforeEach, describe, expect, it, vi } from 'vitest';

import { applyPatientSyncCommand } from '../../app/api/lib/modules/patient-sync/commands/apply-patient-sync-command';
import { applyVisitSyncCommand } from '../../app/api/lib/modules/visit-sync/commands/apply-visit-sync-command';
import { releaseParkedVisitsCommand } from '../../app/api/lib/modules/visit-sync/commands/release-parked-visits-command';
import { handleSourceSyncRecord } from './source-sync-record-handler';

vi.mock('../../app/api/lib/modules/patient-sync/commands/apply-patient-sync-command', () => ({
  applyPatientSyncCommand: vi.fn(),
}));
vi.mock('../../app/api/lib/modules/visit-sync/commands/apply-visit-sync-command', () => ({
  applyVisitSyncCommand: vi.fn(),
}));
vi.mock('../../app/api/lib/modules/visit-sync/commands/release-parked-visits-command', () => ({
  releaseParkedVisitsCommand: vi.fn(),
}));

const applyPatient = vi.mocked(applyPatientSyncCommand);
const applyVisit = vi.mocked(applyVisitSyncCommand);
const release = vi.mocked(releaseParkedVisitsCommand);
const context = { tenantId: 'tenant-1', timeZone: 'Asia/Dubai' };
const visit = { sourceId: 901, sourceVersion: 3, operation: 'upsert', data: { mrn: 'MF1234' } };
const patient = { sourceId: 4512, sourceVersion: 1, operation: 'upsert', data: { mrn: 'MF1234' } };

beforeEach(() => {
  vi.resetAllMocks();
  release.mockResolvedValue({ success: true, data: [] });
});

describe('handleSourceSyncRecord', () => {
  it('should apply a Visit and log its outcome without Visit content', async () => {
    applyVisit.mockResolvedValue({
      success: true,
      data: { outcome: 'created', sourceId: 901, visitId: 70 },
    });

    const records = await handleSourceSyncRecord('visits', visit, context);

    expect(applyVisit).toHaveBeenCalledWith(visit, context);
    expect(records).toEqual([
      {
        level: 'info',
        record: 'visit',
        sourceId: 901,
        sourceVersion: 3,
        operation: 'upsert',
        outcome: 'created',
        emrId: 70,
        retryable: false,
        errors: [],
      },
    ]);
    expect(JSON.stringify(records)).not.toContain('MF1234');
  });

  it('should log a parked Visit as parked', async () => {
    applyVisit.mockResolvedValue({
      success: true,
      data: { outcome: 'parked', sourceId: 901, visitId: null },
    });

    expect(await handleSourceSyncRecord('visits', visit, context)).toMatchObject([
      { outcome: 'parked', emrId: null, level: 'info' },
    ]);
  });

  it('should not retry a permanent failure', async () => {
    applyVisit.mockResolvedValue({ success: false, errors: ['No Doctor'], status: 422 });

    expect(await handleSourceSyncRecord('visits', visit, context)).toMatchObject([
      { level: 'error', outcome: 'failed', retryable: false, errors: ['No Doctor'] },
    ]);
    expect(applyVisit).toHaveBeenCalledTimes(1);
  });

  it('should log an operation the schemas do not accept as null', async () => {
    applyPatient.mockResolvedValue({ success: false, errors: ['bad operation'], status: 400 });

    expect(
      await handleSourceSyncRecord('patients', { ...patient, operation: 'Ravi Kumar' }, context)
    ).toMatchObject([{ record: 'patient', operation: null, outcome: 'failed' }]);
  });

  it('should retry a conflict and give up as retryable after three attempts', async () => {
    applyVisit.mockResolvedValue({ success: false, errors: ['retry'], status: 409 });

    expect(await handleSourceSyncRecord('visits', visit, context)).toMatchObject([
      { outcome: 'failed', retryable: true },
    ]);
    expect(applyVisit).toHaveBeenCalledTimes(3);
  });

  it('should report a thrown error as retryable instead of stopping the worker', async () => {
    applyVisit.mockRejectedValue(new Error('connection lost'));

    expect(await handleSourceSyncRecord('visits', visit, context)).toMatchObject([
      { outcome: 'failed', retryable: true, errors: ['Unexpected Error.'] },
    ]);
  });

  it('should apply a Patient and then release the Visits parked for it', async () => {
    applyPatient.mockResolvedValue({
      success: true,
      data: { outcome: 'created', sourceId: 4512, patientId: 80, mrn: 'MF1234' },
    });
    release.mockResolvedValue({
      success: true,
      data: [
        {
          sourceId: 901,
          success: true,
          outcome: { outcome: 'created', sourceId: 901, visitId: 70 },
        },
        { sourceId: 902, success: false, errors: ['No Doctor'], status: 422 },
      ],
    });

    const records = await handleSourceSyncRecord('patients', patient, context);

    expect(release).toHaveBeenCalledWith(4512, 'MF1234', context);
    expect(records).toMatchObject([
      { record: 'patient', sourceId: 4512, outcome: 'created', emrId: 80 },
      { record: 'visit', sourceId: 901, outcome: 'created', emrId: 70, releasedBy: 4512 },
      {
        record: 'visit',
        sourceId: 902,
        outcome: 'failed',
        retryable: false,
        errors: ['No Doctor'],
        releasedBy: 4512,
      },
    ]);
    expect(JSON.stringify(records)).not.toContain('MF1234');
  });

  it('should still release parked Visits for a Patient skipped as stale', async () => {
    applyPatient.mockResolvedValue({
      success: true,
      data: { outcome: 'skipped', sourceId: 4512, patientId: 80, mrn: null },
    });

    await handleSourceSyncRecord('patients', patient, context);

    expect(release).toHaveBeenCalledWith(4512, null, context);
  });

  it('should not release Visits for a removed, failed or never-stored Patient', async () => {
    applyPatient.mockResolvedValueOnce({
      success: true,
      data: { outcome: 'removed', sourceId: 4512, patientId: 80, mrn: null },
    });
    applyPatient.mockResolvedValueOnce({ success: false, errors: ['bad'], status: 400 });
    applyPatient.mockResolvedValueOnce({
      success: true,
      data: { outcome: 'skipped', sourceId: 4512, patientId: null, mrn: null },
    });

    await handleSourceSyncRecord('patients', patient, context);
    await handleSourceSyncRecord('patients', patient, context);
    await handleSourceSyncRecord('patients', patient, context);

    expect(release).not.toHaveBeenCalled();
  });

  it('should report a release that throws as a retryable failure', async () => {
    applyPatient.mockResolvedValue({
      success: true,
      data: { outcome: 'updated', sourceId: 4512, patientId: 80, mrn: 'MF1234' },
    });
    release.mockRejectedValue(new Error('connection lost'));

    expect(await handleSourceSyncRecord('patients', patient, context)).toMatchObject([
      { record: 'patient', outcome: 'updated' },
      {
        record: 'visit',
        outcome: 'failed',
        retryable: true,
        releasedBy: 4512,
        errors: ['Unexpected Error.'],
      },
    ]);
  });

  it('should log a failed query by its error code, never its message', async () => {
    const failed = Object.assign(
      new Error('Failed query: insert into "patient" ... params: MF1234,Asha,0501234567'),
      { cause: { code: '23514', constraint: 'patient_phone_check' } }
    );
    applyVisit.mockRejectedValue(failed);

    const [line] = await handleSourceSyncRecord('visits', visit, context);

    expect(line.errors).toEqual(['Database error 23514 on patient_phone_check.']);
    expect(JSON.stringify(line)).not.toContain('MF1234');
  });
});
