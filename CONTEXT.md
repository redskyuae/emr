# Domain Glossary

## Tenant

A hospital group or hospital chain (e.g., Apollo Hospitals, Fortis Healthcare). The top-level unit of isolation in the system. All data belongs to a tenant. A tenant owns one or more Facilities. Workspace may appear as user-facing copy, but Tenant is the canonical domain term.

## Tenant Slug

A stable, URL-safe identifier for a Tenant. Generated when the Tenant is created and not changed when the Tenant's display name changes.

## Tenant Time Zone

The IANA time zone used to interpret the Tenant's local operational dates and times, and the clock every date and time in the app is shown in, whatever the viewer's own device time zone. It is chosen at signup (starting from the signing-up browser's time zone) and may be changed only by the Tenant Owner, on the Tenant Profile. Existing Tenants use `Asia/Kolkata` until explicitly configured otherwise.

## Active Tenant

A Tenant currently allowed to operate in the system.

## Inactive Tenant

A Tenant that has been deactivated without being removed from the system.

## Tenant Provisioning

The domain process that turns a new Tenant into an operational Tenant by establishing ownership and baseline configuration. Distinct from signup, which is only one user-facing entry point into provisioning. Tenant Provisioning has two phases: signup, which establishes the Tenant, its Owner, and an active Session; and Tenant Onboarding, which installs the baseline configuration.

## Tenant Onboarding

The second phase of Tenant Provisioning, in which a newly created Tenant receives its baseline configuration (default Masters and the Permission Catalogue). A Tenant is an Onboarded Tenant once this phase completes; onboarding runs at most once per Tenant.

## Facility

A single physical location operated by a Tenant — a hospital, clinic, diagnostic center, or day-care unit. Has a `facilityType` attribute (HOSPITAL, CLINIC, LAB, etc.). Staff and clinical events are always scoped to a Facility within a Tenant.

## Global Reference

Shared reference data used across Tenants for demographic and geographic classification. Global References are distinct from Tenant-scoped Masters, which each Tenant configures independently.

## Language

A Global Reference representing a human language that may be recorded on a Patient.

## Nationality

A Global Reference representing a person's nationality for demographic registration.

## Religion

A Global Reference representing a religion that may be recorded on a Patient.

## Country

A Global Reference representing a country used in addresses and identity-document context.

## State

A Global Reference representing a subdivision of a Country, used in address context.

## Tenant Owner

The top-level user for a Tenant. The creator of a Tenant always becomes the Tenant Owner. A Tenant Owner has Tenant Admin authority for that Tenant, is not necessarily Staff, and is not itself a Role.

## Tenant Admin

An administrative authority belonging to a specific Tenant, including the Tenant Owner and delegated administrators for that Tenant. Manages Facilities, configures Masters, and provisions Staff accounts within their Tenant; Tenant Admin authority does not apply across Tenants.

## Session

An authenticated access period for a user on one browser or device. Signing out ends the current Session only. Revoking all Sessions is a separate administrative/security action.

## Current User

The authenticated user as seen within their Active Tenant for the current Session — their identity, their Tenant membership, their assigned Roles, and their Effective Permissions taken together. The Current User is whoever the Session belongs to and is the subject of the `/api/v1/me` endpoint. A Current User may be a Tenant Owner (who has no Staff profile and no Role Assignments) or a Staff member.

## Role

A Tenant-scoped authorization label that can carry permissions and be assigned to users. Distinct from Staff job profiles, Doctor clinical identity, and authentication-layer membership roles.

## Role Assignment

The association between a Staff member and a Role within a Tenant. A Staff member must have at least one Role Assignment.

## Permission

A system-wide authorization capability representing one allowed action on one protected resource. Permissions are assigned to Roles and are shared by all Tenants.

## Permission Catalogue

The system-wide set of Permissions available for assignment to Roles. Every Tenant sees the same Permission Catalogue.

## Permission Module

A user-facing product area used to group Permissions in the Permission Catalogue, such as Identity & Access, Clinical Masters, or Appointment Masters.

## System Role

A Role provided by the system rather than created by Tenant Admins. Distinct from Tenant Owner authority; System Roles may be edited but are not removed by Tenant Admins.

## Permission Action

The specific operation allowed by a Permission on a protected resource. Permission Actions should be precise enough to distinguish reading, creating, updating, deleting, assigning, revoking, deactivating, and reactivating access.

## Permission Key

A stable identifier for a Permission in `<resource>:<action>` form. The Permission Module groups the Permission separately and is not part of the Permission Key.

## Permission Assignment

The association between a Role and a Permission within a Tenant. A Role's Permission Assignments define what users with that Role are allowed to do.

## Effective Permissions

The complete set of Permissions a user actually holds within a Tenant, expressed as Permission Keys. For a Tenant Owner or Tenant Admin, the Effective Permissions are the entire active Permission Catalogue. For any other user, they are the de-duplicated union of the Permission Assignments of every Role assigned to that user. Effective Permissions are derived from membership and Role Assignments, never stored.

## Staff

A user who works within one or more Facilities under exactly one Tenant. Includes doctors, therapists, nurses, receptionists, and technicians. Not the same as a Doctor or Therapist (see below).

**Staff and User are the same entity, named differently by layer.** Frontend/product copy calls it Staff; the backend, auth layer, and API surface call it User (e.g. the `/api/v1/users` routes and `/identity-access/users` screen both operate on Staff). Treat the terms as synonyms — there is no separate "User" concept distinct from Staff in this domain.

## Doctor

A Staff member with a clinical specialty who sees Patients. A Doctor is always a Staff member, shares that Staff member's active lifecycle, and cannot exist without the underlying Staff identity.

## Therapist

A Staff member who performs Treatment Sessions. A Therapist is always a Staff member, shares that Staff member's active lifecycle, and cannot exist without the underlying Staff identity. Doctor and Therapist are mutually exclusive Staff profiles.

## Therapist Skill

A Tenant-scoped Master representing a capability that qualifies a Therapist to perform particular Treatment Sessions, such as Abhyanga or Shirodhara. A Therapist may have no recorded Therapist Skills or hold multiple, while a Treatment Session may require one. A Therapist Skill cannot be removed while an active Therapist, Treatment, or Treatment Session depends on it.

## DoctorRota

A Tenant-scoped reusable scheduling template that defines a named time window during which Doctors may be scheduled. A DoctorRota is not tied to one Doctor until a Doctor Schedule assigns it; its name identifies the template. Within a Tenant, one active DoctorRota may exist for a given exact time window.

## DoctorSchedule

A Tenant-scoped assignment of one or more DoctorRotas to a Doctor over a date range, repeating weekly or every two weeks. For each day of that cycle it names the DoctorRotas worked; a day with none is a Week Off. A DoctorSchedule defines when a Doctor is available for Appointment booking and the duration used to divide that availability into DoctorSlots. The UI calls it the **Regular Schedule**. Use DoctorSchedule as the canonical term for this concept; Clinician Schedule is not a separate domain concept.

## DoctorCustomSchedule

A Tenant-scoped exception that replaces a Doctor's DoctorSchedule on one or more consecutive dates, with an optional reason. It is one of three types: different hours (other DoctorRotas), Week Off (the Doctor's day off moved to that date) or Leave (the Doctor is away). It never changes the DoctorSchedule: when the DoctorCustomSchedule is removed, those dates follow the DoctorSchedule again. A Doctor has at most one DoctorCustomSchedule on a date. The UI calls it a **Custom Schedule**.

## DoctorSlot

A bookable time interval for a Doctor on a specific date whose start time has not passed. DoctorSlots are derived from the DoctorRotas that apply on that date: those of the DoctorCustomSchedule if there is one, otherwise those of the DoctorSchedule for that day of its cycle. They are not the same as Appointments because no Patient has been booked until an Appointment is created.

## TherapistSchedule

A Tenant-scoped availability assignment of one or more reusable Rota Management time windows to a Therapist over a date range. A TherapistSchedule is independent of DoctorSchedule and identifies when a Therapist may be selected for Treatment Sessions. The current Rota Management API retains the DoctorRota backend name, while Therapist-facing UI calls these reusable time windows Rotas.

## Appointment Slot Reservation

The exclusive reservation of one DoctorSlot for an Appointment, regardless of which DoctorRota exposes that time. One Appointment may hold multiple consecutive Appointment Slot Reservations from the same DoctorRota on the same date.

## Released Appointment Slot Reservation

An Appointment Slot Reservation that no longer blocks booking because its Appointment was cancelled, removed, or rescheduled. It remains part of scheduling history but is excluded from current availability.

## Specialty

A Tenant-scoped Master representing a Doctor's clinical area of expertise or credential (e.g., Cardiology, Pediatrics, Orthopedics). A Specialty is a property of the Doctor and is independent of Facility. Distinct from Department, which is an organizational unit within a Facility — a Department named "Cardiology" may be staffed by Doctors of differing Specialties, and a Doctor keeps their Specialty regardless of where they work. Each Tenant manages its own Specialties independently.

## Patient

A person who receives care at a Facility. Belongs to a Tenant (registered within that tenant's system) and is identified within that Tenant by a Medical Record Number. Not a Staff member, and not a system user — a Patient has no login.

## Legacy Patient

A Patient brought in from the system the Tenant used before the EMR, by the original import or by Patient Sync, rather than registered in the EMR. Recognised by a Source System link or by an MRN that is not in registration's own `MRN-NNNN` form. Shown as Legacy; a Patient registered in the EMR shows as Created here. Distinct from Visit Patient Type (New or Established) and from Patient Registration Status.

## Patient Registration

The process of adding a Patient to a Tenant's system: capturing demographics, contact details, and identifiers, and assigning the Patient's Medical Record Number. Registration does not create a login or Session; it is distinct from any clinical event such as a Visit or Admission.

## Patient Registration Status

The system-controlled state indicating whether a Patient is Provisional or Registered. It is distinct from the Patient's active lifecycle: either registration state may later be deactivated.

## Registered Patient

A Patient whose required identity, demographic, and contact information has completed Patient Registration. A Provisional Patient becomes a Registered Patient when the required information is supplied and validated; only Registered Patients may check in or begin clinical care.

## Provisional Patient

A Patient record created with first name, last name, and phone so an initial Appointment can be booked before full Patient Registration is completed. A Provisional Patient receives a permanent Medical Record Number immediately, but an existing Provisional Patient is not selectable for another Appointment until completed or reconciled and cannot check in or begin clinical care.

## Patient Reconciliation

The deliberate resolution of a Provisional Patient against an existing Patient record. Matching identity or contact details may identify candidates but never links or merges Patient records automatically.

## Inactive Patient

A Patient who has been deactivated without being removed from the system. The Patient's record and history remain retained and readable, but an Inactive Patient is not eligible for new clinical activity — they cannot be selected for a new Appointment, Visit, or Admission until reactivated. Deactivation is reversible and distinct from deletion.

## Medical Record Number

The human-facing identifier for a Patient within a Tenant, assigned by the system when the Patient record is first created and never chosen by the user. A Patient keeps the same Medical Record Number across all of the Tenant's Facilities and registration states, and a Medical Record Number is never reused. Commonly abbreviated MRN.

## Emirates ID

The identity document issued by the United Arab Emirates to every citizen and resident, recorded on a Patient as their primary national identifier. Patient Registration always captures an Emirates ID value: either the real UAE-issued number or the reusable fallback identifier mapped from the Patient Identification Category when the Patient does not have a real Emirates ID. The real number is issued once per person and persists for life; renewing the card reissues the document, not the number. Two active Patients within a Tenant may never share a real Emirates ID beginning with `784`; category fallback identifiers are deliberately reusable. Distinct from the Medical Record Number, which the Tenant issues and controls.

## Patient Photo

A Patient image captured from Emirates ID read integration during Patient Registration. It is read-derived identity evidence, not a general staff-uploaded profile picture, and is cleared when a Patient is registered without an Emirates ID.

## Patient Document

A PDF or image file kept with a Patient, such as an identity scan, an insurance card or an earlier report. It may be uploaded during Patient Registration or added to an existing Patient later, and it is not tied to any Visit. Distinct from an Identity Document, which records the type, number and dates of a passport or similar document rather than a file, and from a Visit Document, which belongs to one Visit.

## Patient Identification Category

A category recorded during Patient Registration when the Patient does not have a real Emirates ID, describing why registration proceeds with a fallback Emirates ID value. It is distinct from Identity Document type; avoid "Emirates ID Type" for this concept.

## Unified Identification Number

The UAE immigration identifier recorded for a Patient, commonly abbreviated UID. It is distinct from the Patient's Emirates ID, Medical Record Number, and passport number. Only Medical Tourists are required to provide a UID.

## Identity Document

A government-issued document recorded on a Patient to evidence their identity, such as a passport, residence visa, national identity card, or driving licence. A Patient may hold any number of Identity Documents, including several of the same kind — a dual national legitimately holds two valid passports. Each carries the details that make it meaningful, such as the country that issued it and the date it expires. Identity Documents are recorded as supporting evidence and are not required to be unique across Patients: two countries may legitimately issue the same passport number. The Emirates ID is a UAE identity document but is recorded as its own Patient attribute rather than as an Identity Document, so that it has exactly one home.

## Medical Tourist

A Patient who travels to receive care outside their usual country of residence. Medical Tourist is a Patient registration flag, not a Patient type separate from Patient.

## Race

A fixed Patient Registration value set representing a broad demographic classification. Distinct from Ethnic Group, which captures a more specific community or ancestry grouping.

## Ethnic Group

A fixed Patient Registration value set representing a Patient's more specific community or ancestry grouping. Distinct from Race, which is broader.

## VIP Patient

A Patient marked for special handling or visibility during administrative and care workflows. VIP is a Patient registration flag, not a Patient type separate from Patient.

## SMS Consent

A Patient communication preference indicating that SMS notifications may be sent to the Patient's recorded mobile number. User-facing copy may say "Enable SMS", but SMS Consent is the canonical domain term.

## Condition Presence

A non-diagnostic intake flag recorded during Patient Registration to note predefined conditions reported or observed at registration. It is distinct from Patient Problem, which is part of the clinical chart.

## Emergency Contact

The person to reach on a Patient's behalf in urgent situations, recorded during Patient Registration with their relationship to the Patient. User-facing copy may say "Next of Kin", but Emergency Contact is the persisted concept. An Emergency Contact is contact information only — not a Patient, not Staff, and not a system user.

## Appointment

A scheduled period for a Patient within a Tenant. A Consultation Appointment assigns a Doctor and reserves one or more consecutive DoctorSlots from the same DoctorRota. A Procedure Appointment records a direct start and end time, requires a Treatment, Treatment Session, and Therapist, may optionally assign a Doctor, and does not consume a DoctorRota or DoctorSlots. An Appointment is a scheduling concept — it leads to a Visit when the Patient arrives and is not the clinical event itself.

## Appointment Rescheduling

Changing the scheduled period of an existing Scheduled or Confirmed Appointment while preserving its Booking Number and non-scheduling booking details. Rescheduling requires a real scheduling change, may change a Consultation Appointment's Doctor and replaces its Slot Reservations, or changes a Procedure Appointment's direct time window without changing its independently assigned Doctor; it returns the Appointment to Scheduled for confirmation, and Checked-in, Completed, Cancelled, and No-show Appointments cannot be rescheduled. Cancelling the original Appointment and creating a replacement is rebooking, not rescheduling.

## Therapist Reassignment

Replacing the Therapist assigned to a future Scheduled or Confirmed Procedure Appointment without changing its Booking Number or scheduled period. Therapist Reassignment is distinct from Appointment Rescheduling and requires an active replacement Therapist with any Therapist Skill required by the Treatment Session.

## Appointment Treatment

The Treatment an Appointment is booked for. A Procedure always has one, delivered as a Patient Treatment Plan Session; a Consultation may have one, which carries over to its Visit at check-in. The Doctor of the Appointment or a Tenant Admin, and no one else, may add or change it while the Appointment is Scheduled or Confirmed. See `docs/adr/0057-a-doctors-appointments-are-scoped-by-the-api.md`.

## Notes for Therapist

What the Doctor of an Appointment, or a Tenant Admin, asks of the Therapist who delivers its Appointment Treatment, such as the oil to use or an area to avoid. Written when the Treatment is added or changed, or on their own afterwards, while the Appointment is Scheduled or Confirmed; anyone who may read the Appointment sees them. Distinct from its remarks, which concern the booking, and from Therapist Notes, which a Therapist writes about how the Session went.

## Appointment Edit

Correcting the booking details of a Scheduled or Confirmed Appointment without changing its status: the AppointmentType, AppointmentReason and remarks of a Consultation, or the Doctor, Room, Therapist and remarks of a Procedure. Changing the Therapist is Therapist Reassignment and needs its own Permission. The scheduled period changes only through Appointment Rescheduling, and the Treatment only as Appointment Treatment.

## Appointment Deletion

Removing an Appointment booked by mistake, so that it no longer shows anywhere and its Appointment Slot Reservations and Patient Treatment Plan Session are free. A Checked-in or Completed Appointment, or one with a Visit, cannot be deleted. Distinct from Appointment Cancellation, which keeps the Appointment and why it did not take place.

## Appointment Cancellation

The irreversible scheduling transition of a Scheduled or Confirmed Appointment to Cancelled while retaining its Booking Number and original scheduling details, recording when and why it was cancelled, and releasing its Appointment Slot Reservations. Once a Patient has Checked In, cancellation belongs to the Visit rather than the Appointment; Completed, Cancelled, and No-show Appointments cannot be cancelled.

## Booking Path

The scheduling workflow selected while booking, currently Consultation or Procedure. A Consultation requires a Doctor, DoctorRota, DoctorSlots, AppointmentMode, AppointmentType, and AppointmentReason. A Procedure requires a direct date/time window and may assign an active Doctor or use N/A; that Doctor assignment is independent of scheduling. A Booking Path determines which booking requirements apply but is distinct from VisitType and AppointmentType.

_Avoid_: Visit Type when referring to the Book Appointment workflow selector

## Booking Number

The permanent, human-facing identifier assigned by the system to an Appointment within a Tenant, formatted as `APT-` followed by a Tenant-scoped sequence beginning at `1001`. A Booking Number is immutable and never reused, including after the Appointment is removed.

## AppointmentMode

A Tenant-scoped Master that defines the channel or format of an Appointment, such as in-person, video, phone, or home visit. Each Tenant manages its own AppointmentModes independently.

## AppointmentType

A Tenant-scoped Master that defines the clinical category or visit type of an Appointment, such as new consultation, follow-up, emergency, or procedure. Distinct from AppointmentMode, which describes the channel or format of the Appointment.

## AppointmentStatus

A Tenant-scoped Master that defines the lifecycle state of an Appointment, such as scheduled, confirmed, checked-in, completed, cancelled, or no-show. Distinct from AppointmentMode, which describes the channel or format of the Appointment, and AppointmentType, which describes the clinical category or visit type.

## Appointment Status Category

The system-defined lifecycle meaning assigned to an AppointmentStatus: Scheduled, Confirmed, Checked In, Completed, Cancelled, or No Show. Tenant-created AppointmentStatuses use a category so lifecycle rules remain stable when display details differ.

## No Show

The AppointmentStatus category of an Appointment the Patient missed. The system sets it once the Appointment's day is over in the Tenant Time Zone, on an Appointment still Scheduled or Confirmed. A Procedure Appointment is missed when neither its Patient Treatment Plan Session nor another Session of the same plan was delivered that day, even if the Patient came for something else; any other Appointment is missed when the Patient has no Visit that day. A Session of the plan that turns out to have been delivered that day, such as one synced late, takes the Appointment out of No Show.

## System Appointment Status

An AppointmentStatus provided to every Tenant for one Appointment Status Category. Its category identifies the system meaning; a Tenant may customize its display details but cannot remove it or change its category.

## AppointmentReason

A Tenant-scoped Master that defines why an Appointment is being booked, either as stated by the Patient or assigned clinically. Distinct from AppointmentType, which describes the clinical category or visit type of the Appointment.

## AppointmentCancelledReason

A Tenant-scoped Master that defines why an Appointment was cancelled. Distinct from AppointmentStatus: the AppointmentStatus records the cancellation state, while AppointmentCancelledReason records the reason behind that transition. Removing a reason prevents future selection but does not erase it from existing Appointment cancellation history.

## Visit

An outpatient clinical event. Occurs when a Patient attends a Facility for a consultation or procedure without being admitted overnight. A Visit is typically preceded by an Appointment but may be walk-in. A Visit is the clinical event an Appointment leads to; the Appointment remains the scheduling concept. Clinical records captured during the encounter — Vital Signs and Clinical Notes — may be attached to the Visit, while longitudinal records (Allergies, Problems, Medications) stay attached to the Patient.

## Queue Token

A same-day ordering number assigned when a Patient checks in for a Visit. A Queue Token belongs to the arrival workflow and is not assigned when an Appointment is booked. Queue Tokens are numbered per Doctor per Tenant-local day in check-in order and are never reused within that day, including when the Visit is cancelled. A Visit without a Doctor takes its token from the Tenant's shared unassigned queue for that day.

## Treatment

A Tenant-scoped Master that names a clinical protocol or programme a Patient may receive, such as Abhyanga + Swedana. A Treatment carries planned Session templates, duration, and resource requirements used when booking a Procedure Appointment. Distinct from Charge Item, which is the priced catalogue entry (a Treatment has at most one), and from VisitType, which classifies the Visit itself.

## Treatment Session

A numbered encounter template belonging to a Treatment (for example Session 1 of 6). Booking a Procedure Appointment selects one Treatment Session. Completing that Appointment as a Visit records the same Treatment and Session on the Visit so later Sessions of the same Treatment can be scheduled independently.

## Treatment Session Structure

The way a Treatment supplies Session templates: Repeatable Treatments use one template for a Patient-specific number of Sessions, while Sequenced Treatments define a fixed ordered set of distinct templates.

## Patient Treatment Plan

A Patient-specific assignment of a Treatment and its planned Sessions. A Patient Treatment Plan is current while Pending or In Progress; a Completed or Stopped plan is retained as treatment history.

## Patient Treatment Plan Session

A Patient-specific planned occurrence within a Patient Treatment Plan. It carries that Patient's Session number and progress independently of the reusable Treatment Session template. Each Session carries its own plan — procedure, durations, preparation, warning, equipment, Room type, and Therapist Skill — copied from the template at assignment and editable for that Patient while the Session is pending and not yet started, without changing the template. Starting a Session links it to an active Visit of the same Patient and marks it In Progress, which freezes its plan; completing that Visit completes the Session, while cancelling or deleting the Visit returns it to pending. A Visit delivers at most one Session of each Plan.

## Patient Treatment Plan Session Reservation

The exclusive reservation of one Patient Treatment Plan Session for a Procedure Appointment. Cancelling or marking the Appointment as No Show releases the reservation so the incomplete Session may be booked again. While it holds the reservation, the Appointment follows its Session, whichever Visit delivers it: Checked In once the Session is started, Completed with it, Checked In again if the Source System corrects it back to in progress, and Scheduled again if the Session returns to pending. A reserved Session may be started in its Appointment's Visit or in any Visit of the Patient on the Appointment's date.

## VisitType

A Tenant-scoped Master that classifies the clinical nature of a Visit, such as OPD Consultation, Follow-up, Procedure, or Vaccination. Distinct from AppointmentType, which classifies the Appointment at booking time — a Walk-in Visit has a VisitType but no Appointment.

## Admit Source

A Tenant-scoped Master that records how a Patient came to a Visit, such as Self / Walk-in, Doctor Referral, Hospital Transfer, or Emergency. Admit Source is optional and is chosen when the Visit is created. Distinct from VisitType, which classifies the clinical nature of the Visit, and from AdmissionType, which classifies an inpatient Admission.

## Visit Patient Type

An assessment shown while creating a Visit. A Patient is New until a completed Visit exists in the active Tenant within the last three calendar years, counted no earlier than creation of the Patient record. A Patient with such a Visit is Established. This is distinct from Patient Registration Status, which is Provisional or Registered, and from VisitType, which classifies the clinical encounter.

## Visit Number

The permanent, human-facing identifier assigned by the system to a Visit within a Tenant, formatted as `VST-` followed by a Tenant-scoped sequence beginning at `1001`. A Visit Number is immutable and never reused, including after the Visit is removed.

## Visit Status

The lifecycle state of a Visit: Checked In, In Consultation, Completed, or Cancelled. Unlike AppointmentStatus, Visit Status is a fixed system-defined set rather than a Tenant-scoped Master — the same values apply to every Tenant.

## Source System

The external hospital information system whose Patients, Visits and treatments the EMR mirrors through Patient Sync, Visit Sync and Treatment Sync. It owns its own identifiers (`sourceId`) and change counters (`sourceVersion`); the EMR never writes back to it.

## Source Visit

A Visit as the Source System describes it, identified by its `sourceId`. A Source Visit maps to exactly one EMR Visit for its whole history, including after it is removed or merged. The EMR Visit keeps its own Visit Number and Queue Token; the Source System's visit number is kept as the legacy visit number.

## Visit Sync

The one-way flow that applies Source Visit changes, received over Ably, to a Tenant's Visits. A change lands only when its `sourceVersion` is higher than the one the Visit holds, or the same with different content (a correction), so older messages, and repeats of the content the Visit holds now, are skipped; a repeat of content that a same-version correction has since replaced lands again. A removed Visit comes back only with a higher `sourceVersion`. The Source System decides whether a Visit is cancelled or finished, and a Visit from an earlier day that it left open is Completed; while today's Visit is open, the EMR's own Visit Status progress is kept. A Source Visit whose Patient the EMR does not have yet becomes a Parked Visit. See `docs/source-sync.md`.

## Source Patient

A Patient as the Source System describes it, identified by its `sourceId`. A Source Patient maps to exactly one EMR Patient for its whole history, including after it is removed or merged. An EMR Patient registered under the same MRN with no Source System link yet becomes that Source Patient's Patient rather than being duplicated.

## Patient Sync

The one-way flow that applies Source Patient changes, received over Ably, to a Tenant's Patients. Like Visit Sync, a change lands only when its `sourceVersion` is higher than the one the Patient holds, or the same with different content, so only repeats of the content the Patient holds now are skipped, and a removed Patient comes back only with a higher `sourceVersion`. Patient Sync writes only the demographic and contact fields the Source System sends; other Patient details stay as the EMR keeps them. See `docs/source-sync.md`.

## Treatment Sync

The one-way flow that applies the Source System's treatments to a Tenant's Patient Treatment Plans, and its treatment sessions to their Patient Treatment Plan Sessions, received over Ably. Like Visit Sync, a change lands only when its `sourceVersion` is higher than the one stored, or the same with different content (a correction); a removed plan or session comes back only with a strictly higher version. A treatment whose Patient has not arrived, or a session whose treatment has not, is held back until it does. A session the Source System completed is completed with the Visit it names when the EMR has that Visit. See `docs/source-sync.md`.

## Last Sync Status

How the most recent Source Sync delivery to a Tenant went, Succeeded or Failed, and when. Failed means at least one of its records was not applied. It is a fact about the last delivery, not about whether the Source System is connected. See `docs/source-sync.md`.

## Parked Visit

A Source Visit held back because its Patient has not arrived through Patient Sync and no EMR Patient has its MRN. It is applied as soon as Patient Sync brings in that Patient. A Parked Visit is sync state, not a Visit: it never appears in Visit lists.

## Source Consultation

The clinical record of one consultation in a Source Visit, as the Source System describes it, identified by its own `sourceId` and naming its Source Visit by `visitSourceId`. It maps to exactly one Consultation note for its whole history, including after it is removed or merged, and owns the Progress Notes, Vital Signs and Visit Diagnoses it writes under that Visit.

## Consultation Sync

The one-way flow that applies Source Consultation changes, received over Ably, under the Tenant's Visits: a Consultation note, a Progress Note per procedure note, Vital Signs and Visit Diagnoses. Like Visit Sync, a change lands only when its `sourceVersion` is higher than the one the Consultation note holds, or the same with different content. Its notes are authored by the Visit's Doctor and signed when the Source System signed them (ADR 0056). It never changes the Visit itself, and rows entered in the EMR are never touched. See `docs/source-sync.md`.

## Parked Consultation

A Source Consultation held back because its Visit has not arrived through Visit Sync. It is applied as soon as Visit Sync brings in that Visit. A Parked Consultation is sync state, not a Clinical Note: it never appears on a Visit.

## Doctor Signed

How the Visits list shows an In Consultation Visit once its Doctor has signed a Clinical Note they wrote on it: the Doctor's part of the Visit is done and it waits to be completed. Doctor Signed is not a Visit Status — signing never changes the Visit lifecycle, and the Visit stays an Active Visit until it is completed or cancelled. It is read from the signed Clinical Notes written by the Visit's Doctor (`doctorSignedAt`); a note signed by anyone else, such as a Nursing note, does not make a Visit Doctor Signed.

## Diagnosis Code

A Tenant-scoped Master of ICD-10-CM codes, each with a title and optional category. ICD-10-CM is the diagnosis code set UAE payers accept on claims, so codes must match the ICD-10-CM format (for example M54.5).

## Ayurveda Diagnosis Code

A Tenant-scoped Master of Ayurveda diagnoses (Roga), each with a code, a name, an optional English name and category, and an optional mapping to the ICD-10-CM Diagnosis Code reported on claims for it. The UAE mandates no Ayurveda code set, so each Tenant maintains its own catalogue.

## Visit Diagnosis

A coded diagnosis recorded on a Visit, drawn from either the Diagnosis Code (ICD-10-CM) or the Ayurveda Diagnosis Code master. Each code system on a Visit has exactly one Principal diagnosis when any are recorded; the rest are Secondary. Visit Diagnoses are captured on the consultation's Diagnosis step (formerly Assessment), edited while the Visit is active, and changed on a Completed Visit only through Visit Amendment.

## Visit Amendment

A correction made to a Completed Visit after it closed, by a user holding the `visit:amend` permission. A Visit Amendment may change the Visit's Doctor, VisitType, Admit Source, Treatment and Session, Purpose of Visit and Remarks, and the Clinical Notes (including signed ones) and Vital Signs recorded on that Visit. It never changes the Visit Status, Visit date, Visit Number or Queue Token. Cancelled Visits cannot be amended. Distinct from updating an Active Visit, which needs no special permission beyond `visit:update`.

## Walk-in Visit

A Visit created at the Facility without a preceding Appointment. Identical to any other Visit once created; the Doctor, when there is one, is supplied directly at Check-in rather than derived from an Appointment. Only an OPD Consultation requires a Doctor; any other VisitType may be checked in without one.

## Active Visit

A Visit in the Checked In or In Consultation Visit Status. A Patient has at most one Active Visit at a time within a Tenant.

## Check-in

The front-desk act that creates a Visit: verifying the Patient is a Registered Patient and active, assigning the Queue Token, and — when an Appointment is being fulfilled — moving that Appointment to its Checked In AppointmentStatus.

## Admission

An inpatient clinical event. Occurs when a Patient is admitted to a Facility and occupies a Bed, typically overnight or for an extended stay. Distinct from a Visit — do not conflate them. An Admission may record the OPD Visit it originated from, but it is never nested inside one.

## Admission Number

The permanent, human-facing identifier assigned by the system to an Admission within a Tenant, formatted as `ADM-` followed by a Tenant-scoped sequence beginning at `1001`. Immutable and never reused, including after the Admission is removed.

## Admission Status

The lifecycle state of an Admission: Admitted, Discharged, or Cancelled. A fixed system-defined set (like Visit Status), not a Tenant-scoped Master.

## AdmissionType

A Tenant-scoped Master that classifies how a Patient came to be admitted, such as Emergency, Elective, Transfer, or Maternity. Distinct from VisitType, which classifies outpatient Visits.

## Active Admission

An Admission in the Admitted status. A Patient has at most one Active Admission at a time within a Tenant, and a Bed hosts at most one Active Admission.

## Bed Transfer

The movement of an Active Admission from one Bed to another within the Tenant, recorded with the source Bed, target Bed, reason, and time. The Admission always reflects the current Bed.

## Discharge

The act that ends an Active Admission: recording the Discharge Disposition and optional Discharge Summary, and releasing the Bed.

## Discharge Disposition

The system-defined outcome of a Discharge: Routine, LAMA (leave against medical advice), Transferred, Deceased, or Absconded. A fixed system-defined set, not a Tenant-scoped Master.

## Discharge Summary

The narrative record captured at Discharge describing the course of the Admission. Stored as text on the Admission.

## Expected Discharge Date

The anticipated date an Active Admission will end. Informational only and editable while the Admission is Admitted.

## Bed Board

The ward-wise operational view of every Bed and its Bed Status, showing the Patient occupying each Occupied Bed.

## Inpatient Census

The list of Admissions, defaulting to Active Admissions, used by ward staff to see who is currently admitted, where, and under which Doctor.

## Charge Item

A Tenant-scoped Master that names a billable service or item, such as a consultation fee, a procedure, an investigation, or a consumable. Its Charge Item Code Type says what its code is: CPT, HCPCS, a UAE regulator service code, or a Local code; CPT and HCPCS codes must match their official formats. It carries one Price, an optional Effective Date, and Active status. An Established or Follow-up Consultation Charge Item may be marked Free Follow-up Eligible; the waiver applies only to a qualifying follow-up Visit. A Visit service designation links the Charge Item to New Consultation, Established Consultation, Follow-up Consultation, or Treatment Session; staff select the actual coded service and level. A Charge Item is the priced catalogue entry a cashier draws Invoice Lines from; it is not itself a bill. Invoice Lines default to its Price, which the cashier may change on the Line. A Procedure Charge Item may price one or more Treatments; billing a Visit for such a Treatment suggests that Charge Item. Charge Items can be entered one by one or imported from a price list file. There are no separate cash, insurance or payer prices (ADR 0058).

## Charge Item Category

The system-defined classification of a Charge Item — `CONSULTATION`, `PROCEDURE`, `INVESTIGATION`, `BED`, `CONSUMABLE`, or `OTHER`. A fixed set used for filtering and for future module integration (a Pharmacy dispense is a `CONSUMABLE` charge, a Lab order an `INVESTIGATION` charge); it is not a Tenant-editable Master.

## Invoice

A Tenant-scoped bill raised for a Patient, optionally linked to the Visit or Admission that generated the charges. An Invoice carries Invoice Lines, an optional Discount, computed totals, and the Payments recorded against it. Cash/self-pay only in the current system; insurance and claims are not modeled.

## Invoice Number

A stable, human-readable identifier for an Invoice, generated as a Tenant-scoped sequence (for example `INV-1001`). Unique within a Tenant and not reused.

## Invoice Line

A single priced row on an Invoice: a description, quantity, unit price, and computed amount. A Line snapshots its description and unit price when added, so later Charge Item price changes never alter an existing Invoice. A Line is either recorded manually by a cashier or generated by the system (a Bed-Day Charge).

## Invoice Status

The lifecycle state of an Invoice — a fixed system set: `DRAFT`, `FINALIZED`, `PARTIALLY_PAID`, `PAID`, `VOID`. Lines and Discount are editable only in `DRAFT`; recording Payments and voiding are the only actions on a `FINALIZED` Invoice.

## Draft Invoice

An Invoice in `DRAFT` status: still being assembled, with Lines and Discount editable and no Payments yet recorded. Only a Draft Invoice may be edited or deleted.

## Finalize

The act of closing a Draft Invoice for editing, moving it to `FINALIZED` (or straight to `PAID` when its grand total is zero). A finalized Invoice is immutable except for recording Payments and voiding.

## Void

The act of cancelling an Invoice that carries no Payments, moving it to `VOID`. A voided Invoice is a permanent record of a bill that was raised and then annulled; correcting a paid Invoice is not possible — Payments are append-only.

## Discount

A flat monetary reduction applied at the Invoice level, between zero and the Invoice subtotal, editable only while the Invoice is a Draft. The grand total is the subtotal less the Discount. Per-line and percentage discounts are not modeled.

## Payment

A monetary amount received against a Finalized Invoice, recorded with a Payment Method and a Receipt Number. Payments are append-only — never edited or deleted — and may be partial; the sum of an Invoice's Payments can never exceed its grand total.

## Payment Method

The tender used for a Payment — a fixed system set: `CASH`, `CARD`, `UPI`, `BANK_TRANSFER`, `CHEQUE`, `OTHER`. It does not include insurance, which is out of scope for the current system.

## Receipt Number

A stable, human-readable identifier for a Payment, generated as a Tenant-scoped sequence (for example `RCP-1001`). Unique within a Tenant and not reused.

## Balance Due

The outstanding amount on an Invoice: its grand total less the amount paid. Always derived, never stored; a `PAID` Invoice has a Balance Due of zero.

## Bed-Day Charge

A system-generated Invoice Line billing a Patient's Bed occupancy for a discharged Admission. The system derives Occupancy Segments from the Admission's Bed Transfer history and prices each segment's days at the Room Type daily rate of the Bed occupied during that segment.

## Occupancy Segment

A continuous span during a single Admission in which the Patient occupied one Bed, bounded by admission, each Bed Transfer, and discharge. Occupancy Segments are the unit from which Bed-Day Charges are computed.

## Master

Reference/configuration data that other modules depend on. Examples: Department, Doctor, Ward, Bed. Masters are configured per Tenant before clinical modules can operate.

## Global Reference

Reference data shared by all Tenants. Unlike a Master, a Global Reference is not configured per Tenant.

## Language

A Global Reference representing a spoken or written language used during Patient registration and communication preferences.

## Nationality

A Global Reference representing a Patient's citizenship or nationality, used during Patient registration and demographics. Distinct from Language, which represents what a Patient speaks or writes.

## Religion

A Global Reference representing a Patient's religious preference, used during Patient registration and care planning. Distinct from Tenant-scoped Masters because Religion values are shared across Tenants.

## Country

A Global Reference representing a country used in Patient addresses and other geographic reference fields. A Country may contain one or more States.

## State

A Global Reference representing a state, province, union territory, or emirate within a Country, used in Patient addresses. A State always belongs to exactly one Country.

## Department

A clinical or administrative unit within a Facility (e.g., Cardiology, Emergency, Radiology).

## Ward

A named section of a Facility containing Beds, used for inpatient care (e.g., ICU, General Ward, Maternity).

## Bed

A physical bed within a Ward, optionally located in a Room. Identified within its Ward by a Bed Number and carrying a Bed Status. A Patient is assigned a Bed upon Admission.

## Bed Number

The human-facing identifier for a Bed within its Ward (e.g., `ICU-01`). Unique within the Ward and compared case-insensitively.

## Bed Status

The operational state of a Bed: Available, Occupied, Reserved, or Maintenance. A fixed system-defined set (like Room Status), not a Tenant-scoped Master. Occupied is system-managed: it is set and cleared only by Admission lifecycle events, never edited directly. Distinct from Room Status, which describes the Room containing the Bed.

## Room

A physical room within a Facility that holds one or more Beds and is classified by a Room Type. A Room is identified within a Tenant by its Room Number, carries a Room Status, and records where it sits (floor, wing, Facility, Department). A Room is the physical container that Beds belong to; it is not itself a Ward, which is an organizational section of a Facility.

## Room Number

The human-facing identifier for a Room within a Tenant (e.g., `101-A`). Unique within the Tenant and compared case-insensitively, so `101-a` and `101-A` are the same Room Number.

## Room Type

A Tenant-scoped Master that classifies Rooms, such as General Ward, Semi Private, Private, Deluxe, or Intensive Care. A Room Type carries a display color and an optional daily rate — the tariff charged per day for a Room of that type, expressed in the Tenant Reporting Currency. Each Tenant manages its own Room Types independently. A Room Type cannot be removed while any Room is still assigned to it.

## Room Status

The operational state of a Room: Available, Occupied, Reserved, Maintenance, or Cleaning. Unlike Asset Status or Work Order Status, Room Status is a fixed system-defined set rather than a Tenant-scoped Master — the same values apply to every Tenant. An Occupied Room cannot be deleted. Distinct from Bed status, which describes an individual Bed rather than the Room containing it.

## Occupancy Rate

The share of a Tenant's Rooms currently in the Occupied Room Status, expressed as a percentage and rounded to one decimal place. A Tenant with no Rooms has an Occupancy Rate of zero. Derived from Room Status, never stored.

## Asset

A trackable piece of physical equipment owned by the Tenant, located at a Facility, serving a Department, and overseen by a Custodian.

## Asset Category

A Tenant-scoped Master that classifies Assets, such as Diagnostic Imaging, Patient Monitoring, Life Support, Surgical, Laboratory, Mobility & Furniture, and IT & Network. Each Asset Category carries a display color used to distinguish it in the UI. Each Tenant manages its own Asset Categories independently.

## Asset Status

A Tenant-scoped Master that defines the operational lifecycle state of an Asset, such as in use, available, under maintenance, under repair, or retired. Distinct from Asset Condition, which describes physical wear rather than operational state.

## System Asset Status

An Asset Status provided to every Tenant whose stable code identifies its system meaning. A Tenant may customize its display details, but cannot change its code.

## Out-of-Service Asset

An Asset in the Maintenance or Repair System Asset Status. Tenant-created Asset Statuses are not considered out of service unless the domain later introduces an explicit classification for them.

## Retired Asset

An Asset in the Retired System Asset Status. It is no longer operational but remains part of the Tenant's Asset portfolio.

## Asset Portfolio Value

The total net book value of the Tenant's Assets. An Asset without a recorded current value contributes zero.

## Tenant Reporting Currency

The single currency in which a Tenant records and aggregates Asset monetary values. Assets within a Tenant do not carry independent currencies.

## Asset Condition

A Tenant-scoped Master that grades the physical condition of an Asset, such as Excellent, Good, Fair, or Poor. Distinct from Asset Status, which describes whether the Asset is operationally in use, available, or out of service.

## Custodian

The Staff member accountable for an Asset. An Asset may also be unassigned when no Custodian is currently responsible for it.

## Work Order

A maintenance job against an Asset, such as preventive maintenance, corrective repair, calibration, or inspection.

## Work Order Technician

The person or external service provider responsible for performing a Work Order. A Work Order Technician may be internal Staff or a vendor and is not necessarily a Staff member.

## Active Work Order

A Work Order whose Work Order Status Category is not Completed. Distinct from a Work Order in the Open category, which is one particular kind of Active Work Order.

## Work Order Type

A Tenant-scoped Master that classifies the nature of the maintenance work in a Work Order, such as Preventive, Corrective, Calibration, or Inspection. Distinct from Work Order Priority, which ranks urgency, and Work Order Status, which tracks lifecycle state. Each Tenant manages its own Work Order Types independently.

## Work Order Priority

A Tenant-scoped Master that ranks the urgency of a Work Order, such as Low, Medium, High, or Critical, and carries a display color for priority badges. Distinct from Work Order Type, which describes the nature of the work, and from Work Order Status, which tracks lifecycle state.

## Work Order Status

A Tenant-scoped Master that defines the lifecycle state of a Work Order. Every Work Order Status belongs to a Work Order Status Category; it is distinct from Asset Status, which describes the operational state of the Asset itself rather than the maintenance job.

## Work Order Status Category

The system-defined lifecycle meaning assigned to a Work Order Status: Open, In Progress, Scheduled, Completed, or Overdue. Tenant-created statuses use a category so lifecycle rules and reporting remain stable when display details or codes differ; Overdue is explicitly assigned rather than inferred from a Work Order's due date.

## System Work Order Status

A Work Order Status provided to every Tenant for one Work Order Status Category. Its stable code identifies the system status; a Tenant may customize its display details, but cannot change its code or remove it.

## Patient Timeline

The reverse-chronological record of everything that happened to one Patient across the Tenant, merging operational, financial, and document activity into a single feed. Distinct from the Patient Chart, which presents longitudinal clinical records grouped by kind rather than ordered by time.

## Consolidated Patient Report

A printable report of one Patient's care over a chosen period of at most 366 days: the period's diagnoses, the Patient Treatment Plans and medications that ran in it, and one row per non-cancelled Visit with the Treatment Sessions given and the progress recorded in its signed Clinical Notes and Vital Signs. It is derived at read time from those records and never stored. Distinct from the Visit Summary, which covers a single Visit, and from the Patient Timeline, which lists events rather than care.

## Timeline Event

A single lifecycle transition that appears on the Patient Timeline, such as a Visit being checked in, an Admission being discharged, or an Invoice being finalized. One record yields one Timeline Event per transition it has undergone — a Visit that was checked in, seen, and completed contributes three Timeline Events, not one. A Timeline Event is derived at read time from the transition timestamps already stored on the underlying record; it is never independently persisted or edited.

## Timeline Event Source

The kind of record a Timeline Event was derived from: Appointment, Visit, Admission, Bed Transfer, Invoice, Payment, Visit Document, Clinical Note, or Patient. Distinct from Visit Status or Admission Status, which are lifecycle states of one record rather than a classification of feed entries.

## Audit Log

The Tenant's append-only record of who did what to which record, and to which Patient: opening a Patient, a Visit or a Consolidated Patient Report, every Visit lifecycle step and amendment, changes to Clinical Notes, Vital Signs, Visit Diagnoses, Visit Documents, Patients, Patient Documents, Invoices, Payments, Roles and Staff, and exports of the Audit Log itself. It is made of Audit Events, stays inside the EMR, and is read and exported only by users holding `audit-log:read` and `audit-log:export`. Distinct from Analytics Events, which leave the system and never carry Patient data, and from Timeline Events, which are derived from a Patient's records and carry no actor.

## Audit Event

One entry in the Audit Log: an Audit Action, the actor (with their name, email and Roles as they were at the time), the record it concerns, the Patient and Visit when known, the time, the IP address and user agent, and for an update or amendment the before and after of each audited field. An Audit Event can never be changed or deleted.

## User Audit

The per-person view of the Audit Log: for each member of the Tenant, when they signed in, each Session from sign-in to how it ended (signed out, ended by an admin or from another of their Sessions, expired, or still active), failed sign-in attempts, the IP addresses and browsers or devices they used, and what they did by Module. It is read from Audit Events and the live Session store; nothing is recorded only for it. The sidebar's Audit Log section lists All Audit Events first, then this view as User Audit Events; both export as CSV or PDF.

## Audit Action

The kind of thing an Audit Event records, such as `visit.amend`, `patient.view` or `audit-log.export`, declared once in the Audit Action catalogue. Each Audit Action belongs to one Module (Visits, Patients, Billing, Identity & Access or Audit Log), one Operation (View, Create, Update, Amend, Delete, Sign, Status change, Assign, Revoke or Export) and one category (access, create, update, delete, export or admin). Everything recorded inside a Visit belongs to the Visits Module.

## Analytics Event

A record of one thing a signed-in user did in the EMR, sent to the vendor's product analytics (PostHog) so the product and customer-success team can see how the product is used. It names the Tenant, the user's internal id and Role codes, and carries only fixed categories, workflow Master codes, yes/no flags, counts and durations: never Patient data, a record identifier, a money amount or anything a user typed. Every Analytics Event is declared in one typed catalogue (`lib/analytics/catalogue.ts`), and anything not declared there is not sent. Distinct from a Timeline Event, which is derived from a Patient's records and shown to staff, and from the Audit Log, which records who did what to which Patient.
