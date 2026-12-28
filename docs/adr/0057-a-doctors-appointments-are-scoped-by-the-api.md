# A Doctor's Appointments are scoped by the API

A user with the Doctor Role reads only the Appointments of the Doctor linked to them. The rule is applied on the server, in every read of Appointments (list, details, Booking Number lookup, both exports and the Therapist Day schedule), through `resolveAppointmentDoctorScope`. An Appointment outside it answers 404, the same as one that does not exist. A Doctor Role with no linked Doctor reads none. A Tenant Admin (the Tenant Owner, an `admin` membership, or the Tenant Admin Role) reads every Appointment, even when they also hold the Doctor Role.

Only the Doctor an Appointment is booked with, or a Tenant Admin, may add or change its Treatment and the Notes for Therapist that go with it, and only until check-in (`PUT /api/v1/appointments/{id}/treatment`). Admins were first refused as well; the hospital asked for them to have every option on every Appointment.

## Why not only in the UI, as for Visits

`/visits` narrows the list in the browser and leaves the Visit API open, because a Patient's Visit history with other Doctors belongs on a Doctor's screens. An upcoming Appointment is a booking, not clinical history, and EMRNODE-30 asks for visibility restricted to the relevant Doctor, so a filter the caller can remove is not enough.

## Consequences

- A Doctor keeps access by id to an Appointment whose Visit is theirs, even when it was booked with another Doctor or with none; the Visit screens read it.
- Editing and deleting an Appointment (`PATCH` and `DELETE /api/v1/appointments/{id}`) apply the same scope, so a Doctor cannot change an Appointment they cannot read.
- The Appointment Dashboard, and the Appointments offered in Create Visit, show a Doctor only their own.
- The Patient Timeline still lists Bookings with every Doctor: it is the Patient's history, behind its own Permission. Opening one that is not the Doctor's answers 404.
- A Consultation only records its Treatment, which check-in copies to the Visit. A Procedure delivers a Session, so its reservation moves with the Treatment: to the next free Session of a current Patient Treatment Plan of that Treatment, or to a new Plan. The replaced Plan is stopped when it was created by a booking and nothing else in it was started, completed or booked.
- Rescheduling and cancelling still follow their own Permissions and are not limited to the Doctor.
