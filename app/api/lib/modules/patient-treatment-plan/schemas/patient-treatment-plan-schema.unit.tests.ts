import { describe, expect, it } from 'vitest';

import {
  addPatientTreatmentPlanSessionsSchema,
  assignPatientTreatmentPlanRequestSchema,
  assignPatientTreatmentPlanSchema,
  patientTreatmentPlanIdSchema,
  patientTreatmentPlanPatientIdSchema,
  patientTreatmentPlanSessionIdSchema,
  patientTreatmentPlanSessionSchema,
  patientTreatmentPlanTenantIdSchema,
  startPatientTreatmentPlanSessionSchema,
  updatePatientTreatmentPlanSessionSchema,
} from './patient-treatment-plan-schema';

describe('Patient Treatment Plan schema', () => {
  it('accepts a Treatment assignment request and rejects unexpected fields', () => {
    expect(
      assignPatientTreatmentPlanRequestSchema.parse({ treatmentId: 2, totalSessions: 5 })
    ).toEqual({ treatmentId: 2, totalSessions: 5 });
    expect(
      assignPatientTreatmentPlanRequestSchema.safeParse({ treatmentId: 2, patientId: 9 }).success
    ).toBe(false);
    expect(
      assignPatientTreatmentPlanRequestSchema.safeParse({ treatmentId: 2, totalSessions: 0 })
        .success
    ).toBe(false);
    expect(
      assignPatientTreatmentPlanRequestSchema.parse({ treatmentId: 2, additionalSessions: 2 })
    ).toEqual({ treatmentId: 2, additionalSessions: 2 });
    expect(
      assignPatientTreatmentPlanRequestSchema.parse({
        treatmentId: 2,
        totalSessions: 5,
        visitId: 7,
      })
    ).toEqual({ treatmentId: 2, totalSessions: 5, visitId: 7 });
    expect(
      assignPatientTreatmentPlanRequestSchema.safeParse({ treatmentId: 2, visitId: 0 }).success
    ).toBe(false);
    expect(
      assignPatientTreatmentPlanRequestSchema.safeParse({ treatmentId: 2, additionalSessions: 101 })
        .success
    ).toBe(false);
  });
  it('should accept a positive integer Session count for an existing Plan', () => {
    expect(
      addPatientTreatmentPlanSessionsSchema.parse({ patientTreatmentPlanId: 12, sessions: 3 })
    ).toEqual({ patientTreatmentPlanId: 12, sessions: 3 });
  });

  it('should reject missing, fractional, and non-positive Session counts', () => {
    for (const payload of [
      { patientTreatmentPlanId: 12 },
      { patientTreatmentPlanId: 12, sessions: 1.5 },
      { patientTreatmentPlanId: 12, sessions: 0 },
    ]) {
      expect(addPatientTreatmentPlanSessionsSchema.safeParse(payload).success).toBe(false);
    }
  });

  it('should accept a Repeatable assignment with a positive count beyond twelve', () => {
    expect(
      assignPatientTreatmentPlanSchema.parse({
        patientId: 1,
        treatmentId: 2,
        sessionStructure: 'REPEATABLE',
        totalSessions: 30,
      })
    ).toMatchObject({ totalSessions: 30 });
    for (const totalSessions of [undefined, null, 0, -1, 1.5]) {
      expect(
        assignPatientTreatmentPlanSchema.safeParse({
          patientId: 1,
          treatmentId: 2,
          sessionStructure: 'REPEATABLE',
          totalSessions,
        }).success
      ).toBe(false);
    }
  });

  it('should reject caller-supplied counts for Sequenced assignments', () => {
    const input = { patientId: 1, treatmentId: 2, sessionStructure: 'SEQUENCED' };
    expect(assignPatientTreatmentPlanSchema.safeParse(input).success).toBe(true);
    expect(
      assignPatientTreatmentPlanSchema.parse({ ...input, additionalSessions: 2 })
    ).toMatchObject({ additionalSessions: 2 });
    expect(assignPatientTreatmentPlanSchema.safeParse({ ...input, totalSessions: 2 }).success).toBe(
      false
    );
    expect(
      assignPatientTreatmentPlanSchema.safeParse({ ...input, sessionStructure: 'OTHER' }).success
    ).toBe(false);
  });

  it('should validate positive patient, Plan and Session IDs and a non-empty Tenant', () => {
    for (const schema of [
      patientTreatmentPlanIdSchema,
      patientTreatmentPlanPatientIdSchema,
      patientTreatmentPlanSessionIdSchema,
    ]) {
      for (const invalid of [0, -1, 1.5, null, ''])
        expect(schema.safeParse(invalid).success).toBe(false);
      expect(schema.parse('12')).toBe(12);
    }
    expect(patientTreatmentPlanTenantIdSchema.safeParse(' ').success).toBe(false);
    expect(patientTreatmentPlanTenantIdSchema.parse(' tenant-a ')).toBe('tenant-a');
  });

  it('should preserve nullable historical Session metadata in responses', () => {
    const session = {
      id: 1,
      tenantId: 'tenant-a',
      patientTreatmentPlanId: 2,
      treatmentSessionId: null,
      sessionNumber: 20,
      label: null,
      procedure: null,
      durationMinutes: null,
      setupMinutes: null,
      cleaningMinutes: null,
      preparation: null,
      warning: null,
      equipment: null,
      roomType: null,
      therapistSkill: null,
      legacyConductionNote: null,
      completionStatus: 'COMPLETED',
      completionSource: 'LEGACY_IMPORT',
      completedVisitId: null,
      completedAt: null,
      startedVisitId: null,
      startedAt: null,
      createdOn: new Date(),
      modifiedOn: new Date(),
    };
    expect(patientTreatmentPlanSessionSchema.parse(session)).toEqual(session);
    // A session the Source System completed may have no Visit in the EMR yet.
    const synced = { ...session, completionSource: 'SOURCE_SYNC', completedAt: new Date() };
    expect(patientTreatmentPlanSessionSchema.parse(synced)).toEqual(synced);
  });

  it('should trim Session plan text and clear empty optional fields', () => {
    expect(
      updatePatientTreatmentPlanSessionSchema.parse({
        procedure: '  Abhyanga with Ksheerabala taila  ',
        preparation: '  Warm the oil.  ',
        warning: '   ',
        equipment: null,
        durationMinutes: 50,
        setupMinutes: 0,
      })
    ).toEqual({
      procedure: 'Abhyanga with Ksheerabala taila',
      preparation: 'Warm the oil.',
      warning: null,
      equipment: null,
      durationMinutes: 50,
      setupMinutes: 0,
    });
  });

  it('should reject an empty Session plan update with the exact message', () => {
    const result = updatePatientTreatmentPlanSessionSchema.safeParse({});

    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.message)).toEqual([
      'At least one Session plan field is required',
    ]);
  });

  it('should enforce Session plan boundaries and reject unknown fields', () => {
    const messages = (payload: unknown) =>
      updatePatientTreatmentPlanSessionSchema
        .safeParse(payload)
        .error?.issues.map((issue) => issue.message);

    expect(messages({ procedure: '  ' })).toEqual(['Procedure cannot be empty']);
    expect(messages({ procedure: null })).toEqual(['Procedure must be text']);
    expect(messages({ procedure: 'a'.repeat(5001) })).toEqual([
      'Procedure must be at most 5000 characters',
    ]);
    expect(messages({ durationMinutes: 0 })).toEqual(['Duration minutes must be at least 1']);
    expect(messages({ durationMinutes: 481 })).toEqual(['Duration minutes must be at most 480']);
    expect(messages({ cleaningMinutes: -1 })).toEqual(['Cleaning minutes must be at least 0']);
    expect(messages({ setupMinutes: 1.5 })).toEqual(['Setup minutes must be an integer']);
    expect(updatePatientTreatmentPlanSessionSchema.parse({ durationMinutes: 480 })).toEqual({
      durationMinutes: 480,
    });
    expect(
      updatePatientTreatmentPlanSessionSchema.safeParse({ label: 'Session 1', warning: 'x' })
        .success
    ).toBe(false);
  });

  it('should require a positive Visit ID to start a Session', () => {
    expect(startPatientTreatmentPlanSessionSchema.parse({ visitId: '5120' })).toEqual({
      visitId: 5120,
    });
    for (const payload of [{}, { visitId: 0 }, { visitId: 1.5 }, { visitId: 1, tenantId: 'x' }]) {
      expect(startPatientTreatmentPlanSessionSchema.safeParse(payload).success).toBe(false);
    }
  });
});
