import { StatusCodes } from 'http-status-codes';
import { z } from 'zod';

import type { ValidationResult } from '@/app/api/lib/utils/types';
import { formatValidationErrors } from '@/app/api/lib/utils/utils';
import { sourceSyncRepository } from '../../source-sync/repository/source-sync-repository';
import {
  isBlockedByRemoval,
  isStaleChange,
  sourceIdentifier,
  type SourceStamp,
  type SourceSyncContext,
} from '../../source-sync/schemas/source-sync-schema';
import { tenantLocalToInstant } from '../../visit-sync/validator/source-visit-mapping';
import { treatmentSyncRepository } from '../repository/treatment-sync-repository';
import {
  sessionProgress,
  treatmentSessionSyncMessageSchema,
  treatmentSyncMessageSchema,
  type SourceTreatment,
  type SourceTreatmentSession,
  type SyncedPlanValues,
  type SyncedSessionValues,
  type TreatmentSessionSyncPlan,
  type TreatmentSyncPlan,
} from '../schemas/treatment-sync-schema';

function invalid(error: z.ZodError): ValidationResult<never> {
  return {
    success: false,
    errors: formatValidationErrors(error),
    status: StatusCodes.BAD_REQUEST,
  };
}

function unprocessable(error: string): ValidationResult<never> {
  return { success: false, errors: [error], status: StatusCodes.UNPROCESSABLE_ENTITY };
}

function stampOf(message: { sourceId: number; sourceVersion: number; hash: string }): SourceStamp {
  return {
    sourceId: message.sourceId,
    sourceHash: message.hash,
    sourceVersion: message.sourceVersion,
  };
}

/**
 * The Patient a Source treatment belongs to: the one Patient Sync brought in under its source
 * id, or else a Patient already in the EMR with its MRN that no other Source Patient owns.
 * `other-source` means the MRN belongs to a Patient synced from a different Source Patient.
 */
async function resolvePatientId(
  tenantId: string,
  source: { patientSourceId: number; mrn: string | null }
): Promise<number | 'other-source' | undefined> {
  const synced = await treatmentSyncRepository.findPatientIdBySourceId(
    tenantId,
    source.patientSourceId
  );

  if (synced !== undefined || !source.mrn) return synced;

  const byMrn = await treatmentSyncRepository.findPatientByMrn(tenantId, source.mrn);

  if (!byMrn) return undefined;

  return byMrn.sourceId === null || byMrn.sourceId === source.patientSourceId
    ? byMrn.id
    : 'other-source';
}

async function resolvePlanValues(
  source: SourceTreatment,
  patientId: number,
  context: SourceSyncContext
): Promise<SyncedPlanValues> {
  const [treatment, visit] = await Promise.all([
    treatmentSyncRepository.findTreatment(
      context.tenantId,
      source.treatmentCode,
      source.treatmentName
    ),
    source.visitSourceId
      ? treatmentSyncRepository.findVisitBySourceId(context.tenantId, source.visitSourceId)
      : Promise.resolve(undefined),
  ]);
  // The schema requires a code or a name, so one of each pair is always there.
  const name = source.treatmentName ?? treatment?.name ?? (source.treatmentCode as string);
  const code = source.treatmentCode ?? treatment?.code ?? (source.treatmentName as string);

  return {
    patientId,
    treatmentName: name,
    treatmentCode: code,
    treatmentId: treatment?.id ?? null,
    templates: treatment?.templates ?? [],
    totalSessions: source.totalSessions,
    sessionStructure: treatment?.sessionStructure ?? 'REPEATABLE',
    // NotStarted, In Progress and Completed follow from the sessions, as for any plan.
    statusOverride: source.status === 'Stopped' ? 'STOPPED' : null,
    assignedAt: source.assignedAt
      ? tenantLocalToInstant(source.assignedAt, context.timeZone)
      : null,
    sourceVisitId: source.visitSourceId,
    // A Visit of another Patient is not linked; nor is one the EMR does not have yet, which is
    // linked when Visit Sync brings it in.
    assignedVisitId: visit && visit.patientId === patientId ? visit.id : null,
  };
}

/**
 * Turns one Treatment Sync message into what to write to the Tenant's Patient Treatment Plans.
 * Stale and repeated messages become a skip. A treatment that is removed, merged or no longer
 * active removes its plan. One whose Patient has not arrived yet is parked, to be applied when
 * Patient Sync brings the Patient in.
 */
export async function validateTreatmentSync(
  payload: unknown,
  context: SourceSyncContext
): Promise<ValidationResult<TreatmentSyncPlan>> {
  const parsed = treatmentSyncMessageSchema.safeParse(payload);

  if (!parsed.success) return invalid(parsed.error);

  const message = parsed.data;
  const { tenantId } = context;
  const stamp = stampOf(message);
  const existing = await treatmentSyncRepository.findPlanBySourceId(tenantId, message.sourceId);

  if (existing && isStaleChange(existing, stamp)) {
    return { success: true, data: { action: 'skip', tenantId, stamp, planId: existing.id } };
  }

  if (message.operation !== 'upsert' || !message.data.isActive) {
    // One the EMR never stored still has its removal recorded, so an older upsert delivered
    // after it cannot create or park the plan again.
    return existing
      ? { success: true, data: { action: 'remove', tenantId, stamp, planId: existing.id } }
      : { success: true, data: { action: 'record-removal', tenantId, stamp } };
  }

  if (!existing) {
    const removal = await sourceSyncRepository.findRemoval(tenantId, 'treatment', stamp.sourceId);

    if (removal && isBlockedByRemoval(removal, stamp)) {
      return { success: true, data: { action: 'skip', tenantId, stamp } };
    }
  }

  const source = message.data;

  // A treatment with no sessions has nothing to plan, so it is acknowledged without a plan. A
  // plan the EMR already holds is not emptied: that change is refused for someone to look at.
  if (source.totalSessions === 0) {
    return existing
      ? unprocessable(
          `Source treatment ${message.sourceId} has no sessions, but the EMR already has a plan for it.`
        )
      : { success: true, data: { action: 'skip', tenantId, stamp } };
  }

  const patientId = await resolvePatientId(tenantId, source);
  const parked = {
    stamp,
    recordType: 'treatment' as const,
    waitsFor: 'patient' as const,
    waitsForSourceId: source.patientSourceId,
    mrn: source.mrn,
    // The validated record, not the raw payload: it re-validates to itself on release.
    message,
  };

  if (patientId === undefined) {
    return { success: true, data: { action: 'park', tenantId, parked } };
  }

  // The MRN names a Patient another Source Patient owns; claiming it would attach the plan
  // to the wrong Patient, and no later change could move it back.
  if (patientId === 'other-source') {
    return unprocessable(
      `Source treatment ${message.sourceId} names the MRN of a Patient synced from another Source Patient.`
    );
  }

  if (existing && existing.patientId !== patientId) {
    return unprocessable(
      `Source treatment ${message.sourceId} belongs to another Patient in the EMR.`
    );
  }

  const values = await resolvePlanValues(source, patientId, context);

  return existing
    ? {
        success: true,
        data: { action: 'update', tenantId, stamp, planId: existing.id, values, deferred: parked },
      }
    : { success: true, data: { action: 'create', tenantId, stamp, values } };
}

/**
 * What a session row holds for a Source session's status. A completed session is completed
 * from the Source System, linked to its Visit when the EMR has it. A session in progress is
 * started in its Visit, and stays pending without one. Scheduled, cancelled and inactive
 * sessions are pending.
 */
function resolveSessionValues(
  source: SourceTreatmentSession,
  visitId: number | null,
  timeZone: string,
  now = new Date()
): SyncedSessionValues {
  const at = (local: string | null) => (local ? tenantLocalToInstant(local, timeZone) : null);
  const status = source.isActive ? source.status : 'Cancelled';
  const pending: SyncedSessionValues = {
    completionStatus: 'PENDING',
    completionSource: null,
    completedVisitId: null,
    completedAt: null,
    startedVisitId: null,
    startedAt: null,
    durationMinutes: source.duration ? source.duration : null,
    sourceVisitId: source.visitSourceId ?? null,
  };

  if (status === 'Completed') {
    return {
      ...pending,
      completionStatus: 'COMPLETED',
      completionSource: 'SOURCE_SYNC',
      completedVisitId: visitId,
      completedAt: at(source.endTime ?? source.startTime ?? source.sessionDate),
    };
  }

  if (status === 'InProgress' && visitId !== null) {
    return {
      ...pending,
      startedVisitId: visitId,
      startedAt: at(source.startTime ?? source.sessionDate) ?? now,
    };
  }

  return pending;
}

/**
 * Turns one Treatment Session Sync message into what to write. A Source session lands on the
 * session row with its number in its treatment's plan. One whose treatment has not arrived,
 * or whose plan has no session of that number yet, is parked until the treatment syncs again.
 * A removed session returns its row to pending.
 */
export async function validateTreatmentSessionSync(
  payload: unknown,
  context: SourceSyncContext,
  now = new Date()
): Promise<ValidationResult<TreatmentSessionSyncPlan>> {
  const parsed = treatmentSessionSyncMessageSchema.safeParse(payload);

  if (!parsed.success) return invalid(parsed.error);

  const message = parsed.data;
  const { tenantId } = context;
  const stamp = stampOf(message);
  const existing = await treatmentSyncRepository.findSessionBySourceId(tenantId, message.sourceId);

  if (existing && isStaleChange({ ...existing, isDeleted: false }, stamp)) {
    return { success: true, data: { action: 'skip', tenantId, stamp, sessionId: existing.id } };
  }

  if (message.operation !== 'upsert') {
    return existing
      ? { success: true, data: { action: 'release', tenantId, stamp, sessionId: existing.id } }
      : { success: true, data: { action: 'record-removal', tenantId, stamp } };
  }

  if (!existing) {
    const removal = await sourceSyncRepository.findRemoval(
      tenantId,
      'treatment-session',
      stamp.sourceId
    );

    if (removal && isBlockedByRemoval(removal, stamp)) {
      return { success: true, data: { action: 'skip', tenantId, stamp } };
    }
  }

  const source = message.data;
  const plan = await treatmentSyncRepository.findPlanBySourceId(tenantId, source.treatmentSourceId);
  const target =
    plan && !plan.isDeleted
      ? await treatmentSyncRepository.findTargetSession(tenantId, plan.id, source.sessionNumber)
      : undefined;

  if (!target) {
    return {
      success: true,
      data: {
        action: 'park',
        tenantId,
        parked: {
          stamp,
          recordType: 'treatment-session',
          waitsFor: 'treatment',
          waitsForSourceId: source.treatmentSourceId,
          mrn: null,
          message,
        },
      },
    };
  }

  // A Visit the EMR does not have yet is linked when it arrives; one it has must be the plan's
  // Patient's, or completing it would complete another Patient's session.
  const visit = source.visitSourceId
    ? await treatmentSyncRepository.findVisitBySourceId(tenantId, source.visitSourceId)
    : undefined;

  if (visit && plan && visit.patientId !== plan.patientId) {
    return unprocessable(
      `Source treatment session ${message.sourceId} names a Visit of another Patient.`
    );
  }

  const values = resolveSessionValues(source, visit?.id ?? null, context.timeZone, now);
  const displaces =
    target.sourceId !== null && target.sourceId !== message.sourceId ? target.sourceId : null;

  // The Source System can send two sessions with one number in a treatment (a session booked
  // twice, say). The one further along holds the row; the other is skipped, not an error.
  if (displaces !== null && sessionProgress(values) <= sessionProgress(target)) {
    return { success: true, data: { action: 'skip', tenantId, stamp } };
  }

  return {
    success: true,
    data: {
      action: 'write',
      tenantId,
      stamp,
      targetId: target.id,
      previousId: existing?.id ?? null,
      displaces,
      values,
    },
  };
}

const linkInputSchema = z.object({ visitSourceId: sourceIdentifier('visitSourceId') });

/** Checks the Source Visit whose Source-completed sessions are about to be linked to it. */
export function validateLinkSourceVisitSessions(
  input: unknown
): ValidationResult<z.infer<typeof linkInputSchema>> {
  const parsed = linkInputSchema.safeParse(input);

  return parsed.success ? { success: true, data: parsed.data } : invalid(parsed.error);
}

const patientLinkInputSchema = z.object({ patientSourceId: sourceIdentifier('patientSourceId') });

/** Checks the Source Patient whose unlinked Source-completed sessions are about to be linked. */
export function validateLinkPatientSourceVisitSessions(
  input: unknown
): ValidationResult<z.infer<typeof patientLinkInputSchema>> {
  const parsed = patientLinkInputSchema.safeParse(input);

  return parsed.success ? { success: true, data: parsed.data } : invalid(parsed.error);
}

const releaseInputSchema = z.object({
  waitsFor: z.enum(['patient', 'treatment']),
  sourceId: sourceIdentifier('sourceId'),
  mrn: z.string().nullable(),
});

/** Checks the record whose parked treatments or sessions are about to be applied. */
export function validateReleaseParkedTreatmentRecords(
  input: unknown
): ValidationResult<z.infer<typeof releaseInputSchema>> {
  const parsed = releaseInputSchema.safeParse(input);

  return parsed.success ? { success: true, data: parsed.data } : invalid(parsed.error);
}
