import {
  and,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  notExists,
  or,
  sql,
} from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import { db } from '@/app/db';
import { appointment as appointmentTable } from '@/app/db/schema/appointment';
import { appointmentStatus as appointmentStatusTable } from '@/app/db/schema/appointment-status';
import {
  patientTreatmentPlanSession as sessionTable,
  patientTreatmentPlanSessionReservation as reservationTable,
} from '@/app/db/schema/patient-treatment-plan';
import { visit as visitTable } from '@/app/db/schema/visit';
import type { AppointmentStatusCategory } from '../../appointment-status/schemas/appointment-status-schema';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type SettledAppointments = {
  noShows: number;
  checkedIn: number;
  completed: number;
};

const isCompleted = eq(sessionTable.completionStatus, 'COMPLETED');
const isStarted = and(
  eq(sessionTable.completionStatus, 'PENDING'),
  isNotNull(sessionTable.startedVisitId)
);
const isPending = and(
  eq(sessionTable.completionStatus, 'PENDING'),
  isNull(sessionTable.startedVisitId)
);

/** The Appointment's booked Session, in the given state. */
function bookedSession(tx: Transaction, tenantId: string, state: SQL | undefined) {
  return exists(
    tx
      .select({ one: sql`1` })
      .from(sessionTable)
      .where(
        and(
          eq(sessionTable.id, appointmentTable.patientTreatmentPlanSessionId),
          eq(sessionTable.tenantId, tenantId),
          eq(sessionTable.isDeleted, false),
          state
        )
      )
  );
}

/** The Appointment still holds its Session: a rebooked Session belongs to its new Appointment. */
function holdsReservation(tx: Transaction, tenantId: string) {
  return exists(
    tx
      .select({ one: sql`1` })
      .from(reservationTable)
      .where(
        and(
          eq(reservationTable.appointmentId, appointmentTable.id),
          eq(
            reservationTable.patientTreatmentPlanSessionId,
            appointmentTable.patientTreatmentPlanSessionId
          ),
          eq(reservationTable.tenantId, tenantId),
          eq(reservationTable.isDeleted, false)
        )
      )
  );
}

/** An Appointment checked in through its own Visit follows that Visit alone (ADR 0030). */
function hasNoOwnVisit(tx: Transaction, tenantId: string) {
  return notExists(
    tx
      .select({ one: sql`1` })
      .from(visitTable)
      .where(
        and(
          eq(visitTable.appointmentId, appointmentTable.id),
          eq(visitTable.tenantId, tenantId),
          ne(visitTable.status, 'CANCELLED'),
          eq(visitTable.isDeleted, false)
        )
      )
  );
}

function forSessions(sessionIds: number[] | undefined) {
  return sessionIds
    ? inArray(appointmentTable.patientTreatmentPlanSessionId, sessionIds)
    : undefined;
}

/**
 * Moves the matching Appointments between categories and returns their ids. The status is the
 * Tenant's System one, resolved by category and never by its mutable code (ADR 0023). Without
 * one nothing moves, so a status a Tenant has not set up never stops a Session from starting.
 */
async function moveAppointments(
  tx: Transaction,
  tenantId: string,
  from: AppointmentStatusCategory[],
  to: AppointmentStatusCategory,
  where: SQL | undefined
): Promise<number[]> {
  const [status] = await tx
    .select({ id: appointmentStatusTable.id })
    .from(appointmentStatusTable)
    .where(
      and(
        eq(appointmentStatusTable.tenantId, tenantId),
        eq(appointmentStatusTable.category, to),
        eq(appointmentStatusTable.isSystem, true),
        eq(appointmentStatusTable.isDeleted, false)
      )
    )
    .limit(1);

  if (!status) return [];

  // Locked in id order, as `lockAppointmentsForSessions` does, before any of them is written.
  const matching = await tx
    .select({ id: appointmentTable.id })
    .from(appointmentTable)
    .where(
      and(
        eq(appointmentTable.tenantId, tenantId),
        eq(appointmentTable.isDeleted, false),
        // Read by id, so a deleted status still tells what its Appointments mean.
        inArray(
          appointmentTable.appointmentStatusId,
          tx
            .select({ id: appointmentStatusTable.id })
            .from(appointmentStatusTable)
            .where(
              and(
                eq(appointmentStatusTable.tenantId, tenantId),
                inArray(appointmentStatusTable.category, from)
              )
            )
        ),
        where
      )
    )
    .orderBy(appointmentTable.id)
    .for('update');
  const ids = matching.map(({ id }) => id);

  if (ids.length > 0) {
    await tx
      .update(appointmentTable)
      .set({ appointmentStatusId: status.id, modifiedOn: new Date() })
      .where(and(eq(appointmentTable.tenantId, tenantId), inArray(appointmentTable.id, ids)));
  }

  return ids;
}

/** Procedure Appointments that follow their booked Session, in the given state. */
function followingSession(
  tx: Transaction,
  tenantId: string,
  state: SQL | undefined,
  sessionIds?: number[]
) {
  return and(
    eq(appointmentTable.bookingPath, 'PROCEDURE'),
    forSessions(sessionIds),
    holdsReservation(tx, tenantId),
    hasNoOwnVisit(tx, tenantId),
    bookedSession(tx, tenantId, state)
  );
}

function followCompletedSessions(tx: Transaction, tenantId: string, sessionIds?: number[]) {
  return moveAppointments(
    tx,
    tenantId,
    ['SCHEDULED', 'CONFIRMED', 'CHECKED_IN'],
    'COMPLETED',
    followingSession(tx, tenantId, isCompleted, sessionIds)
  );
}

function followStartedSessions(tx: Transaction, tenantId: string, sessionIds?: number[]) {
  return moveAppointments(
    tx,
    tenantId,
    // Completed too: the Source System can correct a completed Session back to in progress.
    ['SCHEDULED', 'CONFIRMED', 'COMPLETED'],
    'CHECKED_IN',
    followingSession(tx, tenantId, isStarted, sessionIds)
  );
}

/**
 * Takes back a No Show when one of these Sessions, its own or another of the same plan, turns
 * out to have been delivered in a Visit on the Appointment's own day, as when the Source System
 * sends the day's Sessions late. This is the rule `settleAppointments` marks by. A booked
 * Session that was booked again since stays with its new Appointment.
 */
async function reopenAttendedNoShows(tx: Transaction, tenantId: string, sessionIds: number[]) {
  const attended = await tx
    .selectDistinct({
      id: appointmentTable.id,
      bookedSessionId: appointmentTable.patientTreatmentPlanSessionId,
    })
    .from(appointmentTable)
    .innerJoin(
      appointmentStatusTable,
      and(
        eq(appointmentStatusTable.id, appointmentTable.appointmentStatusId),
        eq(appointmentStatusTable.tenantId, tenantId),
        eq(appointmentStatusTable.category, 'NO_SHOW')
      )
    )
    .innerJoin(
      sessionTable,
      and(
        eq(sessionTable.patientTreatmentPlanId, appointmentTable.patientTreatmentPlanId),
        eq(sessionTable.tenantId, tenantId),
        eq(sessionTable.isDeleted, false)
      )
    )
    .innerJoin(
      visitTable,
      and(
        eq(
          visitTable.id,
          sql`coalesce(${sessionTable.completedVisitId}, ${sessionTable.startedVisitId})`
        ),
        eq(visitTable.tenantId, tenantId),
        eq(visitTable.visitDate, appointmentTable.slotDate),
        eq(visitTable.isDeleted, false)
      )
    )
    .where(
      and(
        eq(appointmentTable.tenantId, tenantId),
        eq(appointmentTable.bookingPath, 'PROCEDURE'),
        eq(appointmentTable.isDeleted, false),
        inArray(sessionTable.id, sessionIds)
      )
    );

  const reservations = attended.flatMap(({ id, bookedSessionId }) =>
    bookedSessionId === null
      ? []
      : [{ tenantId, appointmentId: id, patientTreatmentPlanSessionId: bookedSessionId }]
  );

  if (reservations.length === 0) return;

  // Skips a Session that already has a reservation, which the unique index allows only once.
  const reserved = await tx
    .insert(reservationTable)
    .values(reservations)
    .onConflictDoNothing()
    .returning({ appointmentId: reservationTable.appointmentId });

  if (reserved.length === 0) return;

  await moveAppointments(
    tx,
    tenantId,
    ['NO_SHOW'],
    'SCHEDULED',
    inArray(
      appointmentTable.id,
      reserved.map(({ appointmentId }) => appointmentId)
    )
  );
}

/**
 * Locks every Appointment of the Sessions' plans, which are all that syncing them can change:
 * the plans of the given Sessions, or of those started in a Visit, with the Appointment that
 * Visit was created from. Call it once, before any of those Appointments or Sessions is written.
 * Every such write locks in this order, so no two of them can deadlock.
 */
async function lockAppointmentsForSessions(
  tx: Transaction,
  tenantId: string,
  sessions: { sessionIds: number[] } | { visitId: number }
): Promise<void> {
  const ofPlans = inArray(
    appointmentTable.patientTreatmentPlanId,
    tx
      .select({ planId: sessionTable.patientTreatmentPlanId })
      .from(sessionTable)
      .where(
        and(
          eq(sessionTable.tenantId, tenantId),
          'visitId' in sessions
            ? eq(sessionTable.startedVisitId, sessions.visitId)
            : inArray(sessionTable.id, sessions.sessionIds)
        )
      )
  );

  await tx
    .select({ id: appointmentTable.id })
    .from(appointmentTable)
    .where(
      and(
        eq(appointmentTable.tenantId, tenantId),
        eq(appointmentTable.isDeleted, false),
        'visitId' in sessions
          ? or(
              ofPlans,
              inArray(
                appointmentTable.id,
                tx
                  .select({ id: visitTable.appointmentId })
                  .from(visitTable)
                  .where(
                    and(eq(visitTable.id, sessions.visitId), eq(visitTable.tenantId, tenantId))
                  )
              )
            )
          : ofPlans
      )
    )
    .orderBy(appointmentTable.id)
    .for('update');
}

/**
 * Brings the Procedure Appointments that booked these Sessions in line with them, whichever
 * Visit delivers them: started is Checked In, completed is Completed, and a Session returned to
 * pending returns its Appointment to Scheduled. Call it only for Sessions whose state changed.
 */
async function syncAppointmentsForSessions(
  sessionIds: number[],
  tenantId: string,
  tx: Transaction
): Promise<void> {
  if (sessionIds.length === 0) return;

  await reopenAttendedNoShows(tx, tenantId, sessionIds);
  await followCompletedSessions(tx, tenantId, sessionIds);
  await followStartedSessions(tx, tenantId, sessionIds);
  await moveAppointments(
    tx,
    tenantId,
    ['CHECKED_IN', 'COMPLETED'],
    'SCHEDULED',
    followingSession(tx, tenantId, isPending, sessionIds)
  );
}

/**
 * Settles a Tenant's Appointments as of `today` (its own calendar date). Procedure Appointments
 * whose Session was already started or completed catch up with it; then a Scheduled or Confirmed
 * Appointment from an earlier day that the Patient missed becomes No Show and frees its Session.
 *
 * Missed means: for a booked Session, neither it nor another Session of its plan was delivered
 * that day; for any other Appointment, the Patient has no Visit that day. The second is wider
 * because a walk-in or synced Visit does not say which Appointment it fulfilled.
 *
 * Each step has its own transaction, so it locks its Appointments in one ordered pass and never
 * holds some while waiting for others that staff or Source Sync are changing.
 */
async function settleAppointments(tenantId: string, today: string): Promise<SettledAppointments> {
  const completed = await db.transaction((tx) => followCompletedSessions(tx, tenantId));
  const checkedIn = await db.transaction((tx) => followStartedSessions(tx, tenantId));

  return db.transaction(async (tx) => {
    const planSession = alias(sessionTable, 'plan_session');
    const planDeliveredThatDay = exists(
      tx
        .select({ one: sql`1` })
        .from(planSession)
        .innerJoin(
          visitTable,
          and(
            or(
              eq(visitTable.id, planSession.startedVisitId),
              eq(visitTable.id, planSession.completedVisitId)
            ),
            eq(visitTable.tenantId, tenantId),
            eq(visitTable.isDeleted, false)
          )
        )
        .where(
          and(
            eq(planSession.patientTreatmentPlanId, appointmentTable.patientTreatmentPlanId),
            eq(planSession.tenantId, tenantId),
            eq(planSession.isDeleted, false),
            eq(visitTable.visitDate, appointmentTable.slotDate)
          )
        )
    );
    const visitedThatDay = exists(
      tx
        .select({ one: sql`1` })
        .from(visitTable)
        .where(
          and(
            eq(visitTable.patientId, appointmentTable.patientId),
            eq(visitTable.visitDate, appointmentTable.slotDate),
            eq(visitTable.tenantId, tenantId),
            ne(visitTable.status, 'CANCELLED'),
            eq(visitTable.isDeleted, false)
          )
        )
    );
    const noShows = await moveAppointments(
      tx,
      tenantId,
      ['SCHEDULED', 'CONFIRMED'],
      'NO_SHOW',
      and(
        lt(appointmentTable.slotDate, today),
        hasNoOwnVisit(tx, tenantId),
        or(
          and(
            isNotNull(appointmentTable.patientTreatmentPlanSessionId),
            // Asked this way round, so a Session the Source System has removed counts as missed.
            sql`not ${bookedSession(tx, tenantId, or(isCompleted, isStarted))}`,
            sql`not ${planDeliveredThatDay}`
          ),
          and(isNull(appointmentTable.patientTreatmentPlanSessionId), sql`not ${visitedThatDay}`)
        )
      )
    );

    if (noShows.length > 0) {
      const releasedOn = new Date();
      await tx
        .update(reservationTable)
        .set({ isDeleted: true, modifiedOn: releasedOn, deletedOn: releasedOn })
        .where(
          and(
            eq(reservationTable.tenantId, tenantId),
            inArray(reservationTable.appointmentId, noShows),
            eq(reservationTable.isDeleted, false)
          )
        );
    }

    return {
      noShows: noShows.length,
      completed: completed.length,
      checkedIn: checkedIn.length,
    };
  });
}

export const appointmentStatusSyncRepository = {
  settleAppointments,
  lockAppointmentsForSessions,
  syncAppointmentsForSessions,
};
