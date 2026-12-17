# Tenant Time Zone Defines Local Operational Time

Each Tenant has an IANA time zone used to interpret local operational dates and times such as DoctorSlots and Appointments. Existing Tenants are backfilled to `Asia/Kolkata`, which is also the default for newly provisioned Tenants until they explicitly configure another zone.

Appointment clients submit local `DD-MM-YYYY` dates and `HH:mm` times rather than UTC instants; the server combines them in the Tenant Time Zone when deciding whether a slot has passed. Using the deployment server's time zone was rejected because infrastructure location must not change clinical scheduling behavior, while accepting offsets in every booking request was rejected because the Tenant—not the caller—owns the operational clock.

## Amendment (2026-12): choosing and showing the Tenant Time Zone

Every Tenant had been provisioned as `Asia/Kolkata` with no way to change it, so a Tenant operating from Abu Dhabi had its slots, Visit dates and "today" on Indian time, while some screens formatted instants in the viewer's browser time zone, so one screen mixed two clocks. Now:

- Signup takes an optional `timeZone` (an IANA name). The form starts from the browser's time zone; omitting it still gives `Asia/Kolkata`, the single default in `lib/tenant-time-zone.ts`.
- The Tenant Owner changes it on the Tenant Profile screen (`/tenant-profile`, `PUT /api/v1/tenants/{id}`). Changing it moves "today" for the whole Tenant. Stored Appointment dates and `HH:mm` times are local wall-clock values and are not shifted.
- The client shows every instant (check-in, vitals, notes, admissions, payments, the Patient Timeline) in the Tenant Time Zone through `useTenantTimeZone()`, and works out "today" for list defaults and date pickers in it, never in the browser's zone.
