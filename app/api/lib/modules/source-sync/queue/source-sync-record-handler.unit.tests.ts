import { beforeEach, describe, expect, it, vi } from 'vitest';

import { applyConsultationSyncCommand } from '../../consultation-sync/commands/apply-consultation-sync-command';
import {
  releaseParkedConsultationsCommand,
  releasePatientParkedConsultationsCommand,
} from '../../consultation-sync/commands/release-parked-consultations-command';
import { applyPatientSyncCommand } from '../../patient-sync/commands/apply-patient-sync-command';
import { applyTreatmentSessionSyncCommand } from '../../treatment-sync/commands/apply-treatment-session-sync-command';
import { applyTreatmentSyncCommand } from '../../treatment-sync/commands/apply-treatment-sync-command';
import { linkPatientSourceVisitSessionsCommand } from '../../treatment-sync/commands/link-patient-source-visit-sessions-command';
import { linkSourceVisitSessionsCommand } from '../../treatment-sync/commands/link-source-visit-sessions-command';
import { releaseParkedTreatmentRecordsCommand } from '../../treatment-sync/commands/release-parked-treatment-records-command';
import { applyVisitSyncCommand } from '../../visit-sync/commands/apply-visit-sync-command';
import { releaseParkedVisitsCommand } from '../../visit-sync/commands/release-parked-visits-command';
import { handleSourceSyncRecord } from './source-sync-record-handler';

vi.mock('../../consultation-sync/commands/apply-consultation-sync-command', () => ({
  applyConsultationSyncCommand: vi.fn(),
}));
vi.mock('../../consultation-sync/commands/release-parked-consultations-command', () => ({
  releaseParkedConsultationsCommand: vi.fn(),
  releasePatientParkedConsultationsCommand: vi.fn(),
}));
vi.mock('../../patient-sync/commands/apply-patient-sync-command', () => ({
  applyPatientSyncCommand: vi.fn(),
}));
vi.mock('../../treatment-sync/commands/apply-treatment-sync-command', () => ({
  applyTreatmentSyncCommand: vi.fn(),
}));
vi.mock('../../treatment-sync/commands/apply-treatment-session-sync-command', () => ({
  applyTreatmentSessionSyncCommand: vi.fn(),
}));
vi.mock('../../treatment-sync/commands/link-patient-source-visit-sessions-command', () => ({
  linkPatientSourceVisitSessionsCommand: vi.fn(),
}));
vi.mock('../../treatment-sync/commands/link-source-visit-sessions-command', () => ({
  linkSourceVisitSessionsCommand: vi.fn(),
}));
vi.mock('../../treatment-sync/commands/release-parked-treatment-records-command', () => ({
  releaseParkedTreatmentRecordsCommand: vi.fn(),
}));
vi.mock('../../visit-sync/commands/apply-visit-sync-command', () => ({
  applyVisitSyncCommand: vi.fn(),
}));
vi.mock('../../visit-sync/commands/release-parked-visits-command', () => ({
  releaseParkedVisitsCommand: vi.fn(),
}));

const applyPatient = vi.mocked(applyPatientSyncCommand);
const applyVisit = vi.mocked(applyVisitSyncCommand);
const release = vi.mocked(releaseParkedVisitsCommand);
const applyTreatment = vi.mocked(applyTreatmentSyncCommand);
const applySession = vi.mocked(applyTreatmentSessionSyncCommand);
const releaseTreatmentRecords = vi.mocked(releaseParkedTreatmentRecordsCommand);
const linkSessions = vi.mocked(linkSourceVisitSessionsCommand);
const linkPatientSessions = vi.mocked(linkPatientSourceVisitSessionsCommand);
const applyConsultation = vi.mocked(applyConsultationSyncCommand);
const releaseConsultations = vi.mocked(releaseParkedConsultationsCommand);
const releasePatientConsultations = vi.mocked(releasePatientParkedConsultationsCommand);
const consultation = {
  sourceId: 14988,
  sourceVersion: 48213,
  operation: 'upsert',
  data: { mrn: 'MF1234', visitSourceId: 901 },
};
const treatment = { sourceId: 77, sourceVersion: 2, operation: 'upsert', data: { mrn: 'MF1234' } };
const session = { sourceId: 501, sourceVersion: 1, operation: 'upsert', data: { mrn: 'MF1234' } };
const context = { tenantId: 'tenant-1', timeZone: 'Asia/Dubai' };
const visit = { sourceId: 901, sourceVersion: 3, operation: 'upsert', data: { mrn: 'MF1234' } };
const patient = { sourceId: 4512, sourceVersion: 1, operation: 'upsert', data: { mrn: 'MF1234' } };

beforeEach(() => {
  vi.resetAllMocks();
  release.mockResolvedValue({ success: true, data: [] });
  releaseTreatmentRecords.mockResolvedValue({ success: true, data: [] });
  linkSessions.mockResolvedValue({ success: true, data: [] });
  linkPatientSessions.mockResolvedValue({ success: true, data: [] });
  releaseConsultations.mockResolvedValue({ success: true, data: [] });
  releasePatientConsultations.mockResolvedValue({ success: true, data: [] });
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
    expect(releaseTreatmentRecords).toHaveBeenCalledWith(
      { waitsFor: 'patient', sourceId: 4512, mrn: 'MF1234' },
      context
    );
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
    releaseTreatmentRecords.mockRejectedValue(new Error('connection lost'));

    expect(await handleSourceSyncRecord('patients', patient, context)).toMatchObject([
      { record: 'patient', outcome: 'updated' },
      {
        record: 'visit',
        outcome: 'failed',
        retryable: true,
        releasedBy: 4512,
        errors: ['Unexpected Error.'],
      },
      { record: 'treatment', outcome: 'failed', retryable: true, releasedBy: 4512 },
    ]);
  });

  it("should log the treatments and sessions a Patient's sync released", async () => {
    applyPatient.mockResolvedValue({
      success: true,
      data: { outcome: 'created', sourceId: 4512, patientId: 80, mrn: 'MF1234' },
    });
    releaseTreatmentRecords.mockResolvedValue({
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
          errors: ['Database error 40P01.'],
          retryable: true,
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

    const records = await handleSourceSyncRecord('patients', patient, context);

    expect(releaseTreatmentRecords).toHaveBeenCalledExactlyOnceWith(
      { waitsFor: 'patient', sourceId: 4512, mrn: 'MF1234' },
      context
    );
    expect(records).toMatchObject([
      { record: 'patient', outcome: 'created' },
      { record: 'treatment', sourceId: 77, outcome: 'created', emrId: 9, releasedBy: 4512 },
      {
        record: 'treatment',
        sourceId: 78,
        outcome: 'failed',
        retryable: true,
        errors: ['Database error 40P01.'],
        releasedBy: 4512,
      },
      { record: 'treatment-session', sourceId: 501, outcome: 'created', releasedBy: 77 },
    ]);
  });

  it('should apply a treatment and release the sessions parked for it', async () => {
    applyTreatment.mockResolvedValue({
      success: true,
      data: { outcome: 'updated', sourceId: 77, planId: 9 },
    });
    releaseTreatmentRecords.mockResolvedValue({
      success: true,
      data: [
        {
          record: 'treatment-session',
          sourceId: 501,
          releasedBy: 77,
          success: true,
          outcome: 'updated',
          emrId: 33,
        },
      ],
    });

    const records = await handleSourceSyncRecord('treatments', treatment, context);

    expect(applyTreatment).toHaveBeenCalledWith(treatment, context);
    expect(releaseTreatmentRecords).toHaveBeenCalledWith(
      { waitsFor: 'treatment', sourceId: 77, mrn: null },
      context
    );
    expect(records).toMatchObject([
      { record: 'treatment', sourceId: 77, outcome: 'updated', emrId: 9 },
      { record: 'treatment-session', sourceId: 501, outcome: 'updated', releasedBy: 77 },
    ]);
    expect(JSON.stringify(records)).not.toContain('MF1234');
  });

  it('should link the sessions completed in a Visit once it syncs, or once a Patient releases it', async () => {
    applyVisit.mockResolvedValue({
      success: true,
      data: { outcome: 'created', sourceId: 901, visitId: 70 },
    });
    linkSessions.mockResolvedValueOnce({ success: true, data: [501] });

    expect(await handleSourceSyncRecord('visits', visit, context)).toMatchObject([
      { record: 'visit', sourceId: 901, outcome: 'created' },
      { record: 'treatment-session', sourceId: 501, outcome: 'updated', releasedBy: 901 },
    ]);
    expect(linkSessions).toHaveBeenCalledWith({ visitSourceId: 901 }, context);

    applyPatient.mockResolvedValue({
      success: true,
      data: { outcome: 'created', sourceId: 4512, patientId: 80, mrn: null },
    });
    release.mockResolvedValue({
      success: true,
      data: [
        {
          sourceId: 902,
          success: true,
          outcome: { outcome: 'created', sourceId: 902, visitId: 71 },
        },
      ],
    });
    linkPatientSessions.mockResolvedValueOnce({
      success: true,
      data: [{ visitSourceId: 902, sessionSourceIds: [502, 503] }],
    });

    expect(await handleSourceSyncRecord('patients', patient, context)).toMatchObject([
      { record: 'patient' },
      { record: 'visit', sourceId: 902, releasedBy: 4512 },
      { record: 'treatment-session', sourceId: 502, outcome: 'updated', releasedBy: 902 },
      { record: 'treatment-session', sourceId: 503, outcome: 'updated', releasedBy: 902 },
    ]);
    expect(linkPatientSessions).toHaveBeenCalledWith({ patientSourceId: 4512 }, context);
  });

  it('should retry failed Visit links when a Patient is delivered again', async () => {
    applyPatient.mockResolvedValue({
      success: true,
      data: { outcome: 'skipped', sourceId: 4512, patientId: 80, mrn: null },
    });
    linkPatientSessions.mockRejectedValueOnce(new Error('connection lost')).mockResolvedValueOnce({
      success: true,
      data: [{ visitSourceId: 902, sessionSourceIds: [502] }],
    });

    expect(await handleSourceSyncRecord('patients', patient, context)).toMatchObject([
      { record: 'patient' },
      { record: 'treatment-session', outcome: 'failed', retryable: true, releasedBy: 4512 },
    ]);
    expect(await handleSourceSyncRecord('patients', patient, context)).toMatchObject([
      { record: 'patient' },
      { record: 'treatment-session', sourceId: 502, outcome: 'updated', releasedBy: 902 },
    ]);
  });

  it('should not link sessions for a parked, removed or failed Visit', async () => {
    applyVisit
      .mockResolvedValueOnce({
        success: true,
        data: { outcome: 'parked', sourceId: 901, visitId: null },
      })
      .mockResolvedValueOnce({
        success: true,
        data: { outcome: 'removed', sourceId: 901, visitId: 70 },
      })
      .mockResolvedValueOnce({ success: false, errors: ['bad'], status: 422 });

    for (let i = 0; i < 3; i += 1) await handleSourceSyncRecord('visits', visit, context);

    expect(linkSessions).not.toHaveBeenCalled();
  });

  it('should not release sessions for a parked, removed or failed treatment', async () => {
    applyTreatment
      .mockResolvedValueOnce({
        success: true,
        data: { outcome: 'parked', sourceId: 77, planId: null },
      })
      .mockResolvedValueOnce({
        success: true,
        data: { outcome: 'removed', sourceId: 77, planId: 9 },
      })
      .mockResolvedValueOnce({ success: false, errors: ['bad'], status: 422 });

    for (let i = 0; i < 3; i += 1) await handleSourceSyncRecord('treatments', treatment, context);

    expect(releaseTreatmentRecords).not.toHaveBeenCalled();
  });

  it('should apply a treatment session and retry a conflict', async () => {
    applySession
      .mockResolvedValueOnce({ success: false, errors: ['concurrently'], status: 409 })
      .mockResolvedValueOnce({
        success: true,
        data: { outcome: 'created', sourceId: 501, sessionId: 33 },
      });

    expect(await handleSourceSyncRecord('treatment-sessions', session, context)).toEqual([
      {
        level: 'info',
        record: 'treatment-session',
        sourceId: 501,
        sourceVersion: 1,
        operation: 'upsert',
        outcome: 'created',
        emrId: 33,
        retryable: false,
        errors: [],
      },
    ]);
    expect(applySession).toHaveBeenCalledTimes(2);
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
  it('should apply a consultation and log its outcome without its content', async () => {
    applyConsultation.mockResolvedValue({
      success: true,
      data: { outcome: 'created', sourceId: 14988, noteId: 301 },
    });

    const records = await handleSourceSyncRecord('consultations', consultation, context);

    expect(applyConsultation).toHaveBeenCalledWith(consultation, context);
    expect(records).toEqual([
      {
        level: 'info',
        record: 'consultation',
        sourceId: 14988,
        sourceVersion: 48213,
        operation: 'upsert',
        outcome: 'created',
        emrId: 301,
        retryable: false,
        errors: [],
      },
    ]);
    expect(JSON.stringify(records)).not.toContain('MF1234');
    expect(releaseConsultations).not.toHaveBeenCalled();
  });

  it('should retry a consultation conflict and give up as retryable after three attempts', async () => {
    applyConsultation.mockResolvedValue({ success: false, errors: ['busy'], status: 409 });

    const [record] = await handleSourceSyncRecord('consultations', consultation, context);

    expect(applyConsultation).toHaveBeenCalledTimes(3);
    expect(record).toMatchObject({ outcome: 'failed', retryable: true, errors: ['busy'] });
  });

  it('should release the consultations parked for a Visit once it syncs', async () => {
    applyVisit.mockResolvedValue({
      success: true,
      data: { outcome: 'created', sourceId: 901, visitId: 70 },
    });
    releaseConsultations.mockResolvedValue({
      success: true,
      data: [
        {
          sourceId: 14988,
          success: true,
          outcome: { outcome: 'created', sourceId: 14988, noteId: 301 },
        },
        { sourceId: 14989, success: false, errors: ['busy'], status: 409 },
      ],
    });

    const records = await handleSourceSyncRecord('visits', visit, context);

    expect(releaseConsultations).toHaveBeenCalledWith(901, context);
    expect(records).toMatchObject([
      { record: 'visit', sourceId: 901, outcome: 'created' },
      { record: 'consultation', sourceId: 14988, outcome: 'created', emrId: 301, releasedBy: 901 },
      {
        record: 'consultation',
        sourceId: 14989,
        outcome: 'failed',
        retryable: true,
        releasedBy: 901,
      },
    ]);
  });

  it('should not release consultations for a parked, removed or failed Visit', async () => {
    for (const result of [
      {
        success: true as const,
        data: { outcome: 'parked' as const, sourceId: 901, visitId: null },
      },
      { success: true as const, data: { outcome: 'removed' as const, sourceId: 901, visitId: 70 } },
      { success: false as const, errors: ['bad'], status: 422 },
    ]) {
      applyVisit.mockResolvedValue(result);
      await handleSourceSyncRecord('visits', visit, context);
    }

    expect(releaseConsultations).not.toHaveBeenCalled();
  });

  it("should release the consultations parked for a synced Patient's Visits", async () => {
    applyPatient.mockResolvedValue({
      success: true,
      data: { outcome: 'skipped', sourceId: 4512, patientId: 80, mrn: 'MF1234' },
    });
    releasePatientConsultations.mockResolvedValue({
      success: true,
      data: [
        {
          visitSourceId: 901,
          released: [
            {
              sourceId: 14988,
              success: true,
              outcome: { outcome: 'created', sourceId: 14988, noteId: 301 },
            },
          ],
        },
        {
          visitSourceId: 902,
          released: [{ sourceId: 14989, success: false, errors: ['No Doctor'], status: 422 }],
        },
      ],
    });

    const records = await handleSourceSyncRecord('patients', patient, context);

    // Looked up through the Patient, so a redelivered Patient whose Visits left parking on an
    // earlier delivery still finishes their consultations.
    expect(releasePatientConsultations).toHaveBeenCalledWith(80, context);
    expect(records).toContainEqual(
      expect.objectContaining({ record: 'consultation', sourceId: 14988, releasedBy: 901 })
    );
    expect(records).toContainEqual(
      expect.objectContaining({
        record: 'consultation',
        sourceId: 14989,
        outcome: 'failed',
        retryable: false,
        releasedBy: 902,
      })
    );
  });

  it('should finish a failed consultation release when the Patient is delivered again', async () => {
    applyPatient.mockResolvedValue({
      success: true,
      data: { outcome: 'skipped', sourceId: 4512, patientId: 80, mrn: 'MF1234' },
    });
    releasePatientConsultations
      .mockResolvedValueOnce({
        success: true,
        data: [
          {
            visitSourceId: 901,
            released: [{ sourceId: 14988, success: false, errors: ['busy'], status: 409 }],
          },
        ],
      })
      .mockResolvedValueOnce({
        success: true,
        data: [
          {
            visitSourceId: 901,
            released: [
              {
                sourceId: 14988,
                success: true,
                outcome: { outcome: 'created', sourceId: 14988, noteId: 301 },
              },
            ],
          },
        ],
      });

    const first = await handleSourceSyncRecord('patients', patient, context);
    // Visit 901 left parking on the first delivery, so none is released the second time.
    release.mockResolvedValue({ success: true, data: [] });
    const second = await handleSourceSyncRecord('patients', patient, context);

    expect(first).toContainEqual(
      expect.objectContaining({ record: 'consultation', sourceId: 14988, outcome: 'failed' })
    );
    expect(second).toContainEqual(
      expect.objectContaining({
        record: 'consultation',
        sourceId: 14988,
        outcome: 'created',
        releasedBy: 901,
      })
    );
    expect(releasePatientConsultations).toHaveBeenCalledTimes(2);
  });

  it('should release the consultations of Visits a release applied before it threw', async () => {
    applyPatient.mockResolvedValue({
      success: true,
      data: { outcome: 'created', sourceId: 4512, patientId: 80, mrn: 'MF1234' },
    });
    // Visit 901 was applied, then releasing Visit 902 threw: the release returns no list.
    release.mockRejectedValue(new Error('connection lost'));
    releasePatientConsultations.mockResolvedValue({
      success: true,
      data: [
        {
          visitSourceId: 901,
          released: [
            {
              sourceId: 14988,
              success: true,
              outcome: { outcome: 'created', sourceId: 14988, noteId: 301 },
            },
          ],
        },
      ],
    });

    const records = await handleSourceSyncRecord('patients', patient, context);

    expect(records).toContainEqual(
      expect.objectContaining({ record: 'visit', outcome: 'failed', retryable: true })
    );
    expect(records).toContainEqual(
      expect.objectContaining({
        record: 'consultation',
        sourceId: 14988,
        outcome: 'created',
        releasedBy: 901,
      })
    );
  });

  it("should still release a Patient's consultations when its Visit release throws", async () => {
    applyPatient.mockResolvedValue({
      success: true,
      data: { outcome: 'updated', sourceId: 4512, patientId: 80, mrn: 'MF1234' },
    });
    release.mockRejectedValue(new Error('connection lost'));
    releasePatientConsultations.mockRejectedValueOnce(new Error('connection lost'));

    const records = await handleSourceSyncRecord('patients', patient, context);

    expect(releasePatientConsultations).toHaveBeenCalledWith(80, context);
    expect(records).toContainEqual(
      expect.objectContaining({
        record: 'consultation',
        outcome: 'failed',
        retryable: true,
        releasedBy: 4512,
      })
    );
  });

  it('should report a consultation release that throws as a retryable failure', async () => {
    applyVisit.mockResolvedValue({
      success: true,
      data: { outcome: 'updated', sourceId: 901, visitId: 70 },
    });
    releaseConsultations.mockRejectedValue(new Error('connection lost'));

    const records = await handleSourceSyncRecord('visits', visit, context);

    expect(records[records.length - 1]).toMatchObject({
      level: 'error',
      record: 'consultation',
      outcome: 'failed',
      retryable: true,
      releasedBy: 901,
    });
  });
});
