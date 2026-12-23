import { describe, expect, it } from 'vitest';

import {
  treatmentSessionSyncMessageSchema,
  treatmentSyncMessageSchema,
} from './treatment-sync-schema';

const HASH = 'A'.repeat(64);

const treatment = {
  patientSourceId: 4512,
  mrn: ' DM1739 ',
  visitSourceId: 15834,
  primaryVisitSourceId: null,
  treatmentCode: 'ABH',
  treatmentName: 'Abhyanga',
  detail: 'Whole body',
  totalSessions: 7,
  status: 'InProgress',
  startVisitSourceId: 15834,
  endVisitSourceId: null,
  isActive: true,
  assignedAt: '2026-12-11T10:15:00',
};

const session = {
  treatmentSourceId: 77,
  patientSourceId: 4512,
  mrn: 'DM1739',
  visitSourceId: 15834,
  sessionNumber: 1,
  status: 'Completed',
  sessionDate: '2026-12-11T00:00:00',
  startTime: '2026-12-11T10:30:00',
  endTime: '2026-12-11T11:15:00',
  duration: 45,
  therapistName: 'Lishana',
  isActive: true,
};

const record = (data: unknown, overrides = {}) => ({
  sourceId: 77,
  sourceVersion: 2,
  hash: HASH,
  operation: 'upsert',
  mergedIntoSourceId: null,
  data,
  ...overrides,
});

const errorsOf = (
  schema: typeof treatmentSyncMessageSchema | typeof treatmentSessionSyncMessageSchema,
  value: unknown
) => {
  const result = schema.safeParse(value);
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
};

describe('treatmentSyncMessageSchema', () => {
  it('should keep the stored fields, trim text, lower-case the hash and drop the rest', () => {
    expect(treatmentSyncMessageSchema.parse(record(treatment))).toEqual({
      sourceId: 77,
      sourceVersion: 2,
      hash: 'a'.repeat(64),
      operation: 'upsert',
      data: {
        patientSourceId: 4512,
        mrn: 'DM1739',
        visitSourceId: 15834,
        treatmentCode: 'ABH',
        treatmentName: 'Abhyanga',
        totalSessions: 7,
        status: 'InProgress',
        isActive: true,
        assignedAt: '2026-12-11T10:15:00',
      },
    });
  });

  it.each([null, undefined])('should read a visitSourceId of %s as no Visit', (visitSourceId) => {
    expect(treatmentSyncMessageSchema.parse(record({ ...treatment, visitSourceId }))).toMatchObject(
      { data: { visitSourceId: null } }
    );
  });

  it('should accept a removal without data', () => {
    expect(
      treatmentSyncMessageSchema.parse(record(undefined, { operation: 'removed' }))
    ).toMatchObject({ operation: 'removed', sourceId: 77 });
  });

  it.each([0, null, undefined])(
    'should read totalSessions %s as a treatment with no sessions',
    (totalSessions) => {
      const parsed = treatmentSyncMessageSchema.parse(record({ ...treatment, totalSessions }));

      expect(parsed).toMatchObject({ operation: 'upsert', data: { totalSessions: 0 } });
    }
  );

  it('should require a treatment code or name', () => {
    expect(
      errorsOf(
        treatmentSyncMessageSchema,
        record({ ...treatment, treatmentCode: ' ', treatmentName: null })
      )
    ).toEqual(['treatmentCode or treatmentName is required.']);
  });

  it.each([
    [{ totalSessions: -1 }, 'totalSessions must not be negative.'],
    [{ totalSessions: 2.5 }, 'totalSessions must be a whole number.'],
    [{ totalSessions: 501 }, 'totalSessions must be at most 500.'],
    [{ status: 'Paused' }, 'status must be NotStarted, InProgress, Completed or Stopped.'],
    [{ isActive: 'yes' }, 'isActive must be true or false.'],
    [
      { assignedAt: '2026-02-30T10:00:00' },
      'assignedAt must be a yyyy-MM-ddTHH:mm:ss date and time.',
    ],
    [{ mrn: 'M'.repeat(21) }, 'mrn must be at most 20 characters.'],
    [{ patientSourceId: -1 }, 'patientSourceId must be a positive integer.'],
  ])('should reject %o', (change, error) => {
    expect(errorsOf(treatmentSyncMessageSchema, record({ ...treatment, ...change }))).toContain(
      error
    );
  });
});

function dataOf(value: unknown) {
  const parsed = treatmentSessionSyncMessageSchema.parse(value);
  return parsed.operation === 'upsert' ? parsed.data : undefined;
}

describe('treatmentSessionSyncMessageSchema', () => {
  it('should keep the stored fields and drop the Therapist name', () => {
    expect(dataOf(record(session))).toEqual({
      treatmentSourceId: 77,
      patientSourceId: 4512,
      mrn: 'DM1739',
      visitSourceId: 15834,
      sessionNumber: 1,
      status: 'Completed',
      sessionDate: '2026-12-11T00:00:00',
      startTime: '2026-12-11T10:30:00',
      endTime: '2026-12-11T11:15:00',
      duration: 45,
      isActive: true,
    });
  });

  it('should accept a session number up to 500, and a date with a year below 100', () => {
    expect(dataOf(record({ ...session, sessionNumber: 500 }))).toMatchObject({
      sessionNumber: 500,
    });
    expect(dataOf(record({ ...session, sessionDate: '0001-01-01T00:00:00' }))).toMatchObject({
      sessionDate: '0001-01-01T00:00:00',
    });
    expect(
      errorsOf(
        treatmentSessionSyncMessageSchema,
        record({ ...session, sessionDate: '0001-02-30T00:00:00' })
      )
    ).toEqual(['sessionDate must be a yyyy-MM-ddTHH:mm:ss date and time.']);
  });

  it('should accept a session with no Visit, status or times', () => {
    expect(
      dataOf(
        record({
          ...session,
          visitSourceId: null,
          status: null,
          sessionDate: null,
          startTime: null,
          endTime: null,
        })
      )
    ).toMatchObject({ visitSourceId: null, status: null, startTime: null });
  });

  it.each([
    [{ sessionNumber: 0 }, 'sessionNumber must be a positive integer.'],
    [{ sessionNumber: 501 }, 'sessionNumber must be at most 500.'],
    [{ status: 'Done' }, 'status must be Scheduled, InProgress, Completed or Cancelled.'],
    [{ duration: -5 }, 'duration must be a non-negative integer.'],
    [{ endTime: '11:15' }, 'endTime must be a yyyy-MM-ddTHH:mm:ss date and time.'],
    [{ treatmentSourceId: 'x' }, 'treatmentSourceId must be a positive integer.'],
  ])('should reject %o', (change, error) => {
    expect(
      errorsOf(treatmentSessionSyncMessageSchema, record({ ...session, ...change }))
    ).toContain(error);
  });
});
