# Source Sync

Source Sync keeps the EMR's Patients, Visits, Patient Treatment Plans and the clinical record of
each consultation in step with the Source System. The Source System publishes each change on Ably channels (for example
`MVC:AyurvedicTest:patients` and `MVC:AyurvedicTest:visits`), and an Ably queue rule routes them
all into one Ably Queue. A
long-running worker, `scripts/ably-source-sync-worker.ts`, consumes the queue over AMQP and
applies every record to one Tenant:

- Patients through **Patient Sync**, `applyPatientSyncCommand` (`app/api/lib/modules/patient-sync/`)
- Visits through **Visit Sync**, `applyVisitSyncCommand` (`app/api/lib/modules/visit-sync/`)
- Treatments and their sessions through **Treatment Sync**, `applyTreatmentSyncCommand` and
  `applyTreatmentSessionSyncCommand` (`app/api/lib/modules/treatment-sync/`)
- Consultations through **Consultation Sync**, `applyConsultationSyncCommand`
  (`app/api/lib/modules/consultation-sync/`)

The shared record and batch formats live in `app/api/lib/modules/source-sync/`.

## Real time on Vercel: the Ably webhook

An Ably queue only holds messages until a reader takes them, so on Vercel the drain below has to
be called on a schedule. For changes in real time, an Ably **webhook rule** on the same channels
posts each message to `POST /api/v1/source-sync/webhook` as soon as it is published, and the
route applies it straight away, with the same code the worker and the drain use.

1. In the Vercel project, set `ABLY_API_KEY`, `SOURCE_SYNC_TENANT_ID` and optionally
   `SOURCE_SYNC_CLIENT` (the table under [Running the worker](#running-the-worker)). The route
   needs no queue settings and no `CRON_SECRET`. Redeploy.
2. In the Ably dashboard, under Integrations, add a rule of type **Webhook**:
   - URL: `https://<your-domain>/api/v1/source-sync/webhook`
   - Source: **Message**, with a channel filter that matches the Source System's channels
     (for example `^MVC:AyurvedicTest:`)
   - Encoding: **JSON** (MessagePack is refused with 415). Batched or single, enveloped or not:
     the route reads every form
   - Sign with key: the key in `ABLY_API_KEY`. The route refuses (401) any request without a
     valid `X-Ably-Signature` from that key.
3. Keep the queue rule and the scheduled drain as a backup. A webhook request that fails is
   retried by Ably only for a short while (a few minutes); the queue keeps the change for the
   drain, but only for the queue's TTL (60 minutes by default). A change the drain has not
   applied by then moves to the dead letter queue, and nothing applies it automatically (see
   [Failures](#failures)). A change applied twice is skipped the second time by its source
   version.

The route answers:

- 200 when every batch was applied, skipped or parked.
- 503 when a record failed for a reason that may clear, a setting is missing (naming it) or the
  Tenant does not exist, and 502 when applying threw (for example the database was not reached).
  Ably retries these.
- 422 when a batch can never apply (not a Source Sync batch, another client, or a refused
  record; the logs say which), and 400 when the body is not an Ably message envelope. Ably does
  not retry these; with the queue rule kept, the drain dead-letters the same batch.

A request that passes the settings, signature and MessagePack checks writes one `received` and
one `webhook` line to Vercel's function logs, with `worker: "source-sync-webhook"`, and the same
`batch` lines as the drain, keyed by `webhookRequest` instead of `deliveryTag`. A request refused
by those checks writes nothing; its status shows in the Ably rule's delivery log. Requests can
arrive in parallel: a Visit whose Patient is not in yet is parked and applied when the Patient
arrives, as with the queue, and a Visit or treatment checks for its Patient once more right
after parking, in case the Patient was applied in that instant.

## Running it on Vercel: the scheduled drain

Vercel stops a function after its time limit, so on Vercel nothing keeps a queue connection
open. Instead `GET /api/v1/source-sync/drain` applies whatever is waiting in the queue and stops
when the queue is empty or its time runs out. A scheduler calls it every minute; anything left
waits in the queue for the next call.

Its limits, and what they do not guarantee:

- It takes no new delivery once 40 seconds have passed. It checks every 200 ms, so a delivery
  can start up to 200 ms after that.
- A batch it is still applying gets 10 more seconds. The check runs between records: a batch
  still unfinished then stops before its next record, and the delivery is requeued.
- A single record is never cut short. A record that takes long (a Patient releasing many Parked
  Visits, or a slow database) can carry the drain past Vercel's 60-second limit. Vercel then
  stops the function before the delivery is settled. Ably normally returns an unsettled delivery
  to the queue when the connection closes, but that is Ably's behaviour, not something the drain
  can guarantee.
- A requeued batch starts again from its first record. Records already applied carry the same
  source version and are skipped, but each skip still reads the record (and a skipped Patient
  still tries to release its Parked Visits). A batch whose skipped records alone take longer than
  the time left would never finish on Vercel. There is no checkpoint inside a batch.

The Source System's batches so far are small (a few records each), well inside these limits. For
large batches, such as a backfill, run the worker below instead: it has no time limit.

1. In the Vercel project, under Settings → Environment Variables (Production), set the variables
   in the table below (not `SOURCE_SYNC_LOG_PAYLOAD`) and `CRON_SECRET`, a long random string
   (`openssl rand -hex 32`). Redeploy.
2. The Hobby plan runs a Vercel Cron job only once a day, so `vercel.json` schedules one daily
   call as a backstop. For every minute, use an outside scheduler such as cron-job.org: a job
   that calls `GET https://<your-domain>/api/v1/source-sync/drain` every minute with the header
   `Authorization: Bearer <CRON_SECRET>`. On the Pro plan, change the schedule in `vercel.json` to
   `* * * * *` instead.
3. Stop any `bun run sync:source` worker reading the same queue. Two drains never overlap (a
   database lock makes the second one return `ran: false`), but the worker does not take part
   in that lock.

The route answers:

- 401 without the secret.
- 503 when `CRON_SECRET` is not set (`Source Sync drain is not configured.`, without naming it),
  when another Source Sync setting is missing (naming that setting), or when the configured
  Tenant does not exist.
- 502 when Ably or the database could not be reached before the drain started.
- 200 once the drain ran, with counts of what was applied (never Patient content) and
  `stoppedBy`. A 200 is not always a clean run: read `stoppedBy`.
  - `empty`: nothing left in the queue.
  - `deadline`: time ran out. The drain asked Ably to put back a batch still being applied
    10 seconds later; a batch put back is applied again from its first record. What is left
    waits for the next call, if the scheduler makes one, and the request to put a batch back
    can fail with the connection.
  - `retry`: a record failed for a reason that may clear, such as the database dropping the
    connection while it was applied. The drain asked Ably to put its batch back in the queue,
    for the next call to try again. Neither is guaranteed: the request can fail with the
    connection, and the next call only comes if the scheduler makes it. A `retry` on call after
    call means something is wrong.
  - `error`: Ably dropped the connection, or applying a batch failed unexpectedly. Ably normally
    keeps a delivery the drain did not settle and offers it again, but the drain cannot
    guarantee that.
  - `cancelled`: Ably cancelled the consumer.

None of these outcomes confirms that a change is still waiting. To check, compare the queue's
message count in the Ably dashboard, or the Patients and Visits in the EMR, with what the Source
System sent.

- 200 with `ran: false` when another drain was still running.

Vercel's function logs show the same JSON lines as the worker, with
`worker: "source-sync-drain"`.

## Running the worker

```bash
bun run sync:source
```

| Variable                  | Required | Meaning                                                                                 |
| ------------------------- | -------- | --------------------------------------------------------------------------------------- |
| `ABLY_API_KEY`            | yes      | Ably key allowed to consume the queue (`<appId>.<keyId>:<secret>`)                      |
| `ABLY_QUEUE_ENDPOINT`     | yes      | The queue's AMQP endpoint from the Ably dashboard, or just its host                     |
| `ABLY_SYNC_QUEUE`         | yes      | Queue name, `<appId>:<queue>`                                                           |
| `SOURCE_SYNC_TENANT_ID`   | yes      | Tenant the Patients and Visits belong to; its Tenant Time Zone reads times              |
| `SOURCE_SYNC_CLIENT`      | no       | Only apply batches whose wrapper names this client; others go to the dead letter queue  |
| `SOURCE_SYNC_LOG_PAYLOAD` | no       | `true` prints each batch's full content, Patient details included. Local debugging only |
| `DATABASE_URL`            | yes      | The EMR database                                                                        |
| `CRON_SECRET`             | drain    | Shared secret the scheduler sends to the drain route; the worker does not use it        |

Run `bun run db:migrate` first: Source Sync needs migrations `0088_visit_source_sync`,
`0089_patient_source_sync` and `0090_source_sync_removal`.

The worker holds a connection open, so it must run on a host that stays up (a VM, container
or worker service). It cannot run on Vercel functions: use the scheduled drain above there. It reconnects on its own after a dropped
connection. It exits with an error when it cannot connect at all, or when Ably cancels its
consumer or closes its channel while the connection stays up (after settling the batch in hand),
so run it under a supervisor that restarts it. Run **one** worker per queue: Ably keeps a queue in order only for a
single consumer, and the worker takes one batch at a time, one record at a time.

### Checking that messages arrive

The worker prints one JSON line per event:

| `event`     | When                                                                                       |
| ----------- | ------------------------------------------------------------------------------------------ |
| `started`   | The worker read its settings                                                               |
| `consuming` | It is connected and listening on the queue. Nothing after this means the queue is empty    |
| `received`  | A delivery arrived: its size, format (`enveloped` or `plain`) and whether it is a retry    |
| `batch`     | A batch was applied: type, batch id, mode, counts per outcome and how the delivery settled |
| `record`    | A record failed: its Source id, version, operation and the reason                          |
| `stats`     | Every minute: totals for Patients, Visits and released Visits since the worker started     |

These lines never contain the MRN or other Patient or Visit content. To see exactly what the
Source System sends, run it locally once with `SOURCE_SYNC_LOG_PAYLOAD=true`: each batch then
also prints a `payload` line with its records. That includes Patient details, so never turn it on
in production or on a shared log. Bun's debugger shows the same lines in a browser console:

```bash
bun --inspect-wait scripts/ably-source-sync-worker.ts
```

## Message contract

Each Ably message is one batch. Its data is a wrapper whose `body` is the batch as a JSON string:

```jsonc
{
  "schemaVersion": 1,
  "client": "AyurvedicTest", // checked against SOURCE_SYNC_CLIENT when that is set
  "type": "patients", // patients | visits | treatments | treatment-sessions | consultations
  "sentAt": "2026-12-08T06:30:29.2687342Z",
  "signature": null, // not checked yet: the Source System sends it empty
  "body": "{\"schemaVersion\":1,\"batchId\":\"…\",\"sourceEpoch\":\"…\",\"mode\":\"backfill\",\"dryRun\":false,\"records\":[…]}",
}
```

A batch with `dryRun: true` is acknowledged without applying anything. `mode` (`backfill` or
`delta`) is logged only. Each record in `records` is one change:

```jsonc
{
  "sourceId": 901, // the Source Patient's, Visit's, treatment's, treatment session's or consultation's id
  "sourceVersion": 3, // grows with every change to the record
  "hash": "<64 hex characters>", // content hash of data
  "operation": "upsert", // upsert | removed | merged
  "mergedIntoSourceId": null, // required when operation is merged
  "data": {/* the Source record, required when operation is upsert */},
}
```

## How a record is applied

These rules hold for Patients and Visits (treatments and sessions differ where their section says):

- **Ordering and repeats.** Each synced row stores `source_id`, `source_version` and
  `source_hash`. A record is applied only when its version is higher than the stored one, or
  equal with a different hash (a correction). Anything else is skipped, so any batch can be
  redelivered safely. Only a repeat of the content stored now is skipped: after version 3 with
  hash A is corrected to hash B, a late copy of A has a different hash from B and is applied
  again, so the Source System should publish a correction with a higher version when order matters.
- **removed / merged** soft-delete the row. A merged record continues as `mergedIntoSourceId`,
  which arrives through its own upsert. A later upsert of a removed record restores the same row:
  the unique indexes `patient_tenant_source_idx` and `visit_tenant_source_idx` include deleted
  rows. A deleted row, whether the sync or an EMR user deleted it, comes back only with a
  strictly higher version; a same-version correction does not restore it. Removing a record the EMR never stored (a parked Visit, say, or one not yet delivered)
  records its version in `source_sync_removal`, so an older upsert delivered after the removal is
  skipped rather than creating it. Only a strictly newer upsert brings it back: a same-version
  upsert with other content does not, since a removed record has nothing to correct.

### Patients

An upsert creates the Patient, or updates the one with that `sourceId`. A Patient registered in
the EMR under the same MRN, with no Source System link yet, is taken over rather than duplicated.
An MRN that already belongs to a different Source Patient is refused, and so is an MRN longer than
the Patient's 20 characters (shortening it could match a different Patient). A synced MRN in
registration's own `MRN-NNNN` form (up to `MRN-999999999`) moves the Tenant's MRN counter past it.
Registration also passes over any MRN a Patient already holds, deleted Patients included, so a
synced MRN beyond that range never blocks it. Patient Sync owns only the
columns below; everything else on the Patient (blood group, Next of Kin, payment method…) stays as
the EMR left it.

| Source Patient field                   | EMR Patient                                                                                                                             |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `mrn`, else `tempMrn`                  | MRN (required). A Patient with only a `tempMrn` is registered as provisional                                                            |
| `title`                                | Title (Mr, Mrs, Miss, Master, Baby, Ms, Dr); anything else is left empty                                                                |
| `firstName`, `middleName`, `lastName`  | Names, cut to 100 characters. `firstName` is required; a missing `lastName` becomes `-`                                                 |
| `genderCode`                           | M male, F female, O other; U or anything else unknown                                                                                   |
| `dateOfBirth`                          | Date of birth                                                                                                                           |
| `maritalStatusCode`                    | S single, M married, D divorced, W widowed, A or P other; NA and U leave it empty                                                       |
| `mobile`                               | Phone, spaces removed (required)                                                                                                        |
| `email`                                | Email, when it is a well-formed address                                                                                                 |
| `address.full`, `address.city`         | Address line 1 and city                                                                                                                 |
| `address.country`, `address.emirate`   | Country and state, matched by name or code; the emirate gives the country when it is unmatched and only one country has that state      |
| `nationality`, `religion`, `languages` | Matched by name or code, with a few aliases (Muslim → Islam, Hindu → Hinduism, Philippine → Filipino); the first known language is kept |
| `emiratesId`                           | Emirates ID, digits only, when it is a real ID (784…); placeholders are left out (ADR 0042)                                             |
| `passportNumber`, `uid`                | Passport number and UID                                                                                                                 |
| `isVip`, `isActive`                    | VIP and active flags; a change of `isActive` from what the Patient holds stamps the deactivation or reactivation time                   |

A reference value the EMR does not know (a nationality missing from the master, say) is left
empty rather than failing the Patient; add it to the master and the next change to that Patient
fills it in. Not stored: `facilityCode`, `emiratesIdType`, `isDeceased`, `deceasedDate`.

### Visits

An upsert creates the Visit, or updates the one with that `sourceId`. A Visit created here gets
the EMR's own Visit Number and Queue Token. The Source System's `visitNumber` goes to
`legacy_visit_number` and its `tokenNumber` is not used.

**Parked Visits.** A Visit's Patient is the one Patient Sync brought in under `patientSourceId`,
or else a Patient already in the EMR with its `mrn`. When neither exists yet (the Source System
does not send every Patient before their Visits), the Visit is held in `parked_source_visit` and
the delivery is acknowledged. As soon as Patient Sync applies that Patient, its parked Visits are
applied in the order they arrived. A parked Visit that still fails (an unknown Doctor, say) stays
parked and is tried again the next time its Patient syncs.

| Source Visit field                                             | EMR Visit                                                                           |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `patientSourceId`, else `mrn`                                  | Patient (parked until it exists); an `mrn` over 20 characters rejects the Visit     |
| `clinicianLicense`                                             | Doctor with that registration number (required for an OPD Consultation, ADR 0049)   |
| `visitType`                                                    | VisitType whose code, then name, matches; otherwise the Tenant's `OPD` VisitType    |
| `admitSource`                                                  | Admit Source whose code or name matches, then the default its HL7 name stands for¹  |
| `visitDate`                                                    | Visit date and Check-in time, read in the Tenant Time Zone (required)               |
| `purposeOfVisit`                                               | Purpose of Visit (`chief_complaint`, cut to 500 characters)                         |
| `isCancelled`, `cancellationReason`                            | Cancelled status and reason                                                         |
| `isEnded`, `isDischarged`, `isDoctorAssessmentDone`            | Completed status                                                                    |
| `doctorAssessmentCompletedAt`, `visitEndDate`, `dischargeDate` | Completion time, first one present; `visitEndDate` also gives the cancellation time |

¹ The Source System sends HL7 admit source names. Patient/Self/Walk-in is `SELF`, Physician
referral `DOCREF`, Clinic referral `CLINREF`, Transfer from a hospital `HOSPTRF`, Emergency room
`EMER`, and the other HL7 values (HMO referral, other transfers, Court/law enforcement) `OTHER`.
Information not available, or a value matching no Admit Source, leaves it empty.

The Source System decides whether a Visit is cancelled or finished. A Visit from an earlier day
(in the Tenant Time Zone) that the Source System left open is Completed, as the Dhathri import
treats past Visits: it cannot still be waiting. While today's Source Visit is open, the EMR owns
its progress: an open upsert never moves a Visit back from In Consultation or Completed, and it
reopens a Cancelled Visit as Checked In. If the EMR moves the Visit on while a Source Visit is
being applied, nothing is written and the record is tried again against the new Visit Status.
Completing or cancelling a Visit finishes, or returns to pending, the Treatment Sessions started
in it, as a Visit transition in the EMR does.

Not stored yet: `visitMode`, `visitClassification`, `clinicianName`, `department`,
`patientClass`, `tokenNumber`, `facilityCode`, `appointmentSourceId`,
`doctorAppointmentSourceId`, `parentVisitSourceId`, `isTemporary`.

### Treatments

A Source treatment becomes a **Patient Treatment Plan**. An upsert creates the plan, or updates
the one with that `sourceId` (`patient_treatment_plan.source_id`).

**Parked treatments.** A treatment's Patient is found as a Visit's is: by `patientSourceId`, or
else by `mrn`. An `mrn` that belongs to a Patient synced from a different Source Patient is
refused. When neither exists yet, the treatment is held in `parked_source_treatment_record` and
applied as soon as Patient Sync applies that Patient. A Patient's sync also applies the sessions
still parked for any of its treatments, so a release that failed part-way resumes when the
Patient is delivered again.

| Source treatment field           | EMR Patient Treatment Plan                                                                                                                                                                                                                                                                                              |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `patientSourceId`, else `mrn`    | Patient (parked until it exists). A plan never moves to another Patient: a treatment whose Patient changed is refused                                                                                                                                                                                                   |
| `treatmentCode`, `treatmentName` | Treatment whose code, then name, matches. The plan keeps the Source code and name (one may be missing, not both). With no match the plan has no Treatment and is Repeatable                                                                                                                                             |
| `totalSessions`                  | Planned sessions (0 to 500). A treatment with 0 or none is skipped and creates no plan; if the EMR already has a plan for it, the change fails instead. Otherwise the plan gets one pending session per planned session, copied from the Treatment's Session templates when one matched, else named after the treatment |
| `status`                         | `Stopped` stops the plan. NotStarted, InProgress and Completed follow from its sessions, as for any plan                                                                                                                                                                                                                |
| `isActive`                       | `false` removes the plan, as `removed` does                                                                                                                                                                                                                                                                             |
| `assignedAt`                     | The plan's creation date, read in the Tenant Time Zone                                                                                                                                                                                                                                                                  |
| `visitSourceId`                  | The Visit the plan was assigned in (`assigned_visit_id`), when it is the plan's Patient's. Kept as `source_visit_id` and linked when Visit Sync brings that Visit in. A closed Visit shows the plans assigned in it as well as the Sessions delivered in it                                                             |

A later change to `totalSessions` adds pending sessions, or drops sessions above the new count.
Sessions that were started, completed or synced are never dropped: such a change is refused.
When the only obstacle is an Appointment that booked one of them, the change is parked instead
and tried again on the Patient's next sync, by when the booking may have ended. A removed treatment hides its plan with its sessions; a newer upsert brings them back.
Not stored: `visitSourceId`, `primaryVisitSourceId`, `startVisitSourceId`, `endVisitSourceId`,
`detail`.

### Treatment sessions

A Source treatment session lands on the session with its `sessionNumber` in the plan of its
`treatmentSourceId` (`patient_treatment_plan_session.source_id`). A session whose treatment has
not arrived, or whose plan has no session of that number yet, is parked and applied when its
treatment next syncs.

The Source System can send two sessions with one number in a treatment (a session booked twice,
or rebooked after a cancellation). The one further along holds the row: completed, then started
in a Visit, then pending. A session that is no further along than the one holding its number is
skipped, not failed; it comes back only if the Source System sends it again.

| Source `status`                                     | EMR session                                                                                                                                                                                                                                                                                    |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Completed`                                         | Completed, with completion source `SOURCE_SYNC`, at `endTime` (else `startTime`, else `sessionDate`). Linked to the Visit of `visitSourceId` when the EMR has it, or as soon as Visit Sync brings that Visit in; a link that fails is retried when the Visit or its Patient is delivered again |
| `InProgress`                                        | Started in the Visit of `visitSourceId`, at `startTime`, while that Visit is open. Completed with the Visit if it was completed meanwhile; pending when it was cancelled, or the EMR does not have it                                                                                          |
| `Scheduled`, `Cancelled`, none, or `isActive` false | Pending                                                                                                                                                                                                                                                                                        |

`duration` sets the session's duration when it is more than 0. The Visit must be the plan's
Patient's. A Visit delivers at most one session of each plan, so a second session started or
completed in the same Visit is refused. A removed
session returns to pending. Not stored: `patientSourceId` and `mrn` (the treatment gives the
Patient) and `therapistName` (the EMR records no Therapist on a plan session).

### Consultations

A Source Consultation is the clinical record of one consultation in a Source Visit. Its own
`sourceId` is not the Visit's: it names its Visit with `visitSourceId`. It is written under the
EMR Visit that Visit Sync holds for that Source Visit. It never changes the Visit itself: Visit
Sync alone sets its status, times and Purpose of Visit. The exact fields read and dropped are in
[`source-sync-consultation-included.json`](source-sync-consultation-included.json) and
[`source-sync-consultation-excluded.json`](source-sync-consultation-excluded.json), laid out like
the message.

**Parked consultations.** A consultation whose Visit the EMR does not have yet is held in
`parked_source_consultation` and the delivery is acknowledged. As soon as Visit Sync applies that
Visit, its parked consultations are applied in the order they arrived. Every delivery of a
Patient also applies the consultations parked for any of that Patient's Visits, found through the
Visits the EMR holds, so a release that failed is finished when the Patient comes again. A
released consultation that still fails (its Visit has no Doctor, say) stays parked, and the
delivery that released it is still acknowledged: it is not dead-lettered. Correct the cause, then
have the Source System send the Visit or its Patient again to retry it. A parked same-version
correction waits for its Visit even when the version it corrects is applied meanwhile.

**What one consultation writes.** Each consultation owns a set of rows under its Visit:

- one Consultation note (Clinical Note Type `CONS`), keyed by the consultation's `sourceId` with
  its `source_version` and `source_hash`, like a Visit;
- one Progress Note (Clinical Note Type `PROG`) per entry in `procedureNotes`, with its `text` as
  Subjective. A `**Label:**` heading in the text keeps its words but loses its bold: the Visit
  Summary reads such headings to find Treatment Session and consultation notes;
- one Vital Signs row per vital sign set;
- one Visit Diagnosis per code the Tenant has. Entries naming one code, in any case, are one
  diagnosis, Primary if any of them is. A code the Visit already has, from the EMR or another
  consultation, is not recorded again, and the Visit keeps to the Visit editor's limit of 20
  diagnoses; the rest are listed in the Assessment under "Diagnoses over the Visit limit". A
  narrative sent for a code the Visit already has is listed there too, under "Notes on diagnoses
  already on the Visit", and the Visit's own row is left as it is.

Before it writes, the sync locks the Visit row, as Visit Sync and the Visit editor do, and checks
again that the Visit is live with the same Patient and Doctor, and that the diagnoses still fit
(the limit, and no code twice). When something changed since the consultation was validated,
nothing is written and it fails as retryable, to be validated again.

The Progress Notes, Vital Signs and Visit Diagnoses carry `source_consultation_id` and are replaced
as a set on every applied upsert: the old set is soft-deleted and the new one inserted. Rows entered
in the EMR have no `source_consultation_id` and are never touched. Saving the Visit's diagnosis list
in the EMR keeps the id on each diagnosis saved as it was; one whose type or notes were edited there
belongs to the EMR from then on, and the sync no longer corrects or removes it. A removed or merged
consultation soft-deletes its note and its whole set. Ordering, repeats and removals follow [How a
record is applied](#how-a-record-is-applied), keyed on the Consultation note
(`clinical_note_tenant_source_idx` includes deleted rows). Writes and removals of one consultation
take a transaction lock on its source id, so a removal and an older upsert arriving together cannot
leave the consultation live.

**Author and signing (ADR 0056).** Every row is authored and recorded as the user of the Visit's
Doctor, so a Visit with no Doctor refuses the consultation. When `endVisit.hasSignature` is true
the notes are signed, at the first of `visitEndedAt`, `assessmentCompletedAt` or `endedAt` (Tenant
Time Zone), or at the time of the sync when none is sent. A signed note by the Visit's Doctor
shows an In Consultation Visit as Doctor Signed. Otherwise the notes are drafts.

The consultation must belong to the Visit's Patient: the one Patient Sync linked under
`patientSourceId` or, for a Patient it never linked, the one with its `mrn`. The Tenant must have
the `CONS` and `PROG` Clinical Note Types, which Tenant provisioning seeds.

| Source Consultation field                                                                  | EMR                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `visitSourceId`                                                                            | The Visit (parked until it exists)                                                                                                                                                                                                                                                                                |
| `patientSourceId`, else `mrn`                                                              | Checked against the Visit's Patient                                                                                                                                                                                                                                                                               |
| `illnesses[]` (current first), `endVisit.presentingComplaint`, `reviewOfSystems`, `pfsh`   | Consultation note Subjective: Chief complaint, Presenting complaint, Present condition / HPI, Review of systems, Past medical history, Family / social history                                                                                                                                                    |
| `physicalExam` (systems and `ayurveda`), `endVisit.examinationFinding`                     | Consultation note Objective: Examination / red flags, Examination findings, Prakriti, Vikriti / body condition, Ayurvedic examination                                                                                                                                                                             |
| `impression`, `diagnosisRemarks`, diagnoses whose code no master has or past the limit     | Consultation note Assessment, each diagnosis as code — description — narrative                                                                                                                                                                                                                                    |
| `plan`, `endVisit.recommendation`, `endVisit.sickLeave` with `sickLeaveFrom`/`sickLeaveTo` | Consultation note Plan                                                                                                                                                                                                                                                                                            |
| `procedureNotes[].text`                                                                    | A Progress Note each                                                                                                                                                                                                                                                                                              |
| `vitalSigns[]` (`setId`, `takenAt`, `name`, `value`, `unit`)                               | A Vital Signs row per `setId`, at `takenAt` (else the Visit's check-in time). Pulse, BP (`120/80` or Systolic/Diastolic, mmHg), Temp (°F converted), RR, SpO2, Height (m and in converted), Weight (lb converted) and BMI fill their columns (a `%` only for SpO2); any other unit, name or reading goes to notes |
| `painAssessments[].score`                                                                  | Pain score on the Vital Signs row taken at the same `enteredAt`, else a row of its own                                                                                                                                                                                                                            |
| `diagnoses[]` (`code`, `isPrimary`, `narrative`)                                           | Visit Diagnosis by `code`, ICD-10-CM first then Ayurveda; the first primary per code system is Principal unless the Visit has another; `narrative` is its notes (500 characters)                                                                                                                                  |
| `endVisit.hasSignature`, `visitEndedAt`, `assessmentCompletedAt`, `endedAt`                | Signed or draft, and the signing time                                                                                                                                                                                                                                                                             |

Notes are written as `**Label:**` blocks, the format of the Visit's consultation form, so the
Visit Summary shows them. Not stored yet: the Patient history lists (`allergies`,
`medicalConditions`, `problems`, `currentMedications`, `prescriptions`, `priorOperations`,
`immunizations`, `smoking`, `physicalActivity`, `pregnancies`, `growth`), `labs`, `procedures`,
`consents`, `addenda`, `painEpisodes`, the E/M fields, and the encounter, discharge and education
parts of `endVisit`.

## Failures

Ably keeps each delivery in the queue until the worker settles it, by the worst record in it:

| Result                                                                                                                                                                                                                                                         | What the worker does                                          |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Every record applied, skipped as stale, or parked                                                                                                                                                                                                              | Acknowledges it, and Ably removes it                          |
| Retryable: the database threw, or conflicts (including a Visit the EMR moved on) outlasted three attempts                                                                                                                                                      | Waits 5 seconds and returns it to the queue to try again      |
| Permanent: an invalid batch or record, an MRN or Emirates ID that belongs to another Patient, an unknown Doctor, a second Active Visit, a consultation delivered for a Visit with no Doctor (a parked one released later stays parked instead), another client | Rejects it to the Ably dead letter queue `<appId>:deadletter` |

Records already applied from a rejected or requeued batch are skipped as stale when it comes back.
A delivery that stays unacknowledged while the worker is down waits in the queue for the queue's
TTL (60 minutes by default). Past that, or when the queue is full, Ably moves it to the dead
letter queue, which has a TTL of its own. To recover a failed record, fix the cause (add the
Doctor, say) and have the Source System publish it again with a higher `sourceVersion`.

## Last sync status

Each delivery or webhook batch that is processed records how it went in `source_sync_status`, one
row per Tenant: Succeeded when it was acknowledged, Failed when it was requeued or dead-lettered
(or could not be read at all). The Appointments page shows it as a badge, through
`GET /api/v1/source-sync/status`. A failure keeps the time of the last success.

The badge is about the last delivery, not about the connection: a drain that finds the queue empty,
or cannot reach Ably, records nothing. A time that stops moving while the Source System is busy
means changes are not arriving; look at the logs. Recording never changes what happens to a
delivery: if it fails, it is logged and the delivery is settled as usual.

## Ably setup

The Source System owns the Ably app, the channels, the queue and its queue rule. The EMR team
needs from it:

1. An API key that can **subscribe to queues**: a resource of `[queue]*`, or this queue alone.
   A key limited to channels (`*`, `MVC:*`) does not cover queues. Ably uses the key as the AMQP
   login: the part before the colon is the user name and the part after it is the password. Set
   it as `ABLY_API_KEY`.
2. The queue name (`<appId>:<queue>`) for `ABLY_SYNC_QUEUE`, and its AMQP endpoint from the
   queue's page in the Ably dashboard for `ABLY_QUEUE_ENDPOINT`. Queues are tied to one region,
   so the host must be that region's.
3. The queue rule's format: **JSON**, not MessagePack. The worker reads both enveloped and
   non-enveloped messages.
4. An agreement that `sourceVersion` grows with every change, and that Visit times are the
   Tenant's local wall-clock time.

Open questions for the Source System: what `sourceEpoch` means (the Patient and Visit batches
carry different ones; if a new epoch restarts `sourceVersion`, later changes would be skipped as
stale), and when `signature` will be filled in and how to check it.
