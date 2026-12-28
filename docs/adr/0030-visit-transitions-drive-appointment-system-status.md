# Visit Transitions Drive Appointment System Status

When a Visit is created from an Appointment, the Visit's lifecycle transitions move that Appointment's AppointmentStatus, in the same database transaction as the Visit write:

- Check-in → the Tenant's System AppointmentStatus in the `CHECKED_IN` category.
- Complete → the `COMPLETED` category.
- Cancel the Visit → back to the `SCHEDULED` category.

The status is always resolved by System category rather than by code, exactly as Appointment creation resolves `SCHEDULED` under ADR 0023, because Tenants may edit or delete the mutable code. A Walk-in Visit has no Appointment and skips this entirely.

This keeps the Appointment as the scheduling record and the Visit as the clinical event (ADR 0022) while ensuring the two never disagree about whether the Patient arrived. Requiring reception to move the Appointment separately after Check-in was rejected: the arrival is a single real-world act, and a second manual step is a second chance to leave a stale Scheduled Appointment behind.

Cancelling a Visit returns the Appointment to Scheduled so the front desk can simply check the Patient in again — a mis-scanned Patient at 9am must not cost the Appointment its slot. The Appointment itself is not cancelled: cancelling an Appointment, and marking it No Show, remain the Appointment module's operations, because they are scheduling decisions with their own reason codes rather than consequences of the Patient being in the building. Storing and restoring the Appointment's prior status was rejected as state the domain does not otherwise need; Scheduled is the only status a re-checkable Appointment can meaningfully hold.

## Update: Sessions drive Procedure Appointments, and missed Appointments become No Show

A Visit moves only the Appointment it was created from. Walk-in and synced Visits name none, so a Procedure Appointment stayed Scheduled although its Treatment Session was delivered. A Procedure Appointment without a Visit of its own now follows the Patient Treatment Plan Session it reserved (ADR 0046): Checked In when the Session starts, Completed when it completes, Scheduled when it returns to pending. This happens in the transaction that changes the Session, whether staff or Treatment Sync changed it. An Appointment with its own Visit still follows that Visit alone. For the same reason a reserved Session may be started in any Visit on its Appointment's date, not only in the Visit created from the Appointment.

No Show is set by a daily job (`GET /api/v1/appointments/settle`), not by staff. It takes a Scheduled or Confirmed Appointment whose day is over in the Tenant Time Zone. For a Procedure Appointment, whether its Session was delivered decides; a Patient who came that day for something else still missed the Treatment. Another Session of the same plan delivered that day counts as attendance, because staff may start a different number than the one booked. Any other Appointment has nothing to tell it apart from an unlinked Visit, so any Visit by the Patient that day keeps it from No Show, and it stays as it was.

The job runs an hour after the daily Source Sync drain, so late Sessions usually arrive first. One that arrives later, for the booked Session or another of the same plan, still takes the Appointment out of No Show, unless the booked Session was booked again meanwhile. Unlike a cancellation, No Show keeps the Appointment's Slot Reservations: the time has passed, and they record when the Appointment was.
