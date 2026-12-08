# Visit Sync

Visit Sync keeps the EMR's Visits in step with the Source System. The Source System publishes
each change to a Visit on an Ably channel, and an Ably queue rule routes those messages into an
Ably Queue. A long-running worker, `scripts/ably-visit-subscriber.ts`, consumes the queue over
AMQP and applies every message to one Tenant through `applyVisitSyncCommand`
(`app/api/lib/modules/visit-sync/`).

## Running the worker

```bash
bun run sync:visits
```

| Variable               | Required | Meaning                                                                          |
| ---------------------- | -------- | -------------------------------------------------------------------------------- |
| `ABLY_API_KEY`         | yes      | Ably key allowed to consume the queue (`<appId>.<keyId>:<secret>`)               |
| `ABLY_QUEUE_ENDPOINT`  | yes      | The queue's AMQP endpoint from the Ably dashboard, or just its host              |
| `ABLY_VISIT_QUEUE`     | yes      | Queue name, `<appId>:<queue>`                                                    |
| `ABLY_VISIT_CHANNEL`   | no       | Only apply messages routed from this channel; others go to the dead letter queue |
| `VISIT_SYNC_TENANT_ID` | yes      | Tenant the Visits belong to; its Tenant Time Zone reads times                    |
| `DATABASE_URL`         | yes      | The EMR database                                                                 |

The worker holds a connection open, so it must run on a host that stays up (a VM, container
or worker service). It cannot run on Vercel functions. It reconnects on its own after a dropped
connection and exits with an error only if it cannot connect at all, so run it under a
supervisor that restarts it. Run **one** worker per queue: Ably keeps a queue in order only for a
single consumer. It takes one message at a time and logs one JSON line per message with the
Source Visit id, version, operation, outcome and errors. It never logs the MRN or other Visit
content.

## Message contract

```jsonc
{
  "sourceId": 901, // the Source Visit's id
  "sourceVersion": 3, // grows with every change to the Source Visit
  "hash": "<64 hex characters>", // content hash of data
  "operation": "upsert", // upsert | removed | merged
  "mergedIntoSourceId": null, // required when operation is merged
  "data": {/* Source Visit, required when operation is upsert */},
}
```

`data` may be sent as a JSON object or as a JSON string.

## How a message is applied

- **Ordering and repeats.** Each Visit stores `source_id`, `source_version` and `source_hash`.
  A message is applied only when its version is higher than the stored one, or equal with a
  different hash. Anything else is skipped, so any message can be redelivered safely.
- **upsert** creates the Visit, or updates the one with that `sourceId`. A Visit created here gets
  the EMR's own Visit Number and Queue Token. The Source System's `visitNumber` goes to
  `legacy_visit_number` and its `tokenNumber` is not used.
- **removed / merged** soft-delete the Visit. A merged Source Visit continues as
  `mergedIntoSourceId`, which arrives through its own upsert. A later upsert of a removed Source
  Visit restores the same row. The unique index `visit_tenant_source_idx` includes deleted rows.

| Source Visit field                                             | EMR Visit                                                                           |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `mrn`                                                          | Patient with that Medical Record Number (required; there is no Patient sync yet)    |
| `clinicianLicense`                                             | Doctor with that registration number (required for an OPD Consultation, ADR 0049)   |
| `visitType`                                                    | VisitType whose code, then name, matches; otherwise the Tenant's `OPD` VisitType    |
| `admitSource`                                                  | Admit Source whose code or name matches; otherwise empty                            |
| `visitDate`                                                    | Visit date and Check-in time, read in the Tenant Time Zone (required)               |
| `purposeOfVisit`                                               | Purpose of Visit (`chief_complaint`, cut to 500 characters)                         |
| `isCancelled`, `cancellationReason`                            | Cancelled status and reason                                                         |
| `isEnded`, `isDischarged`, `isDoctorAssessmentDone`            | Completed status                                                                    |
| `doctorAssessmentCompletedAt`, `visitEndDate`, `dischargeDate` | Completion time, first one present; `visitEndDate` also gives the cancellation time |

The Source System decides whether a Visit is cancelled or finished. While a Source Visit is still
open, the EMR owns its progress: an open upsert never moves a Visit back from In Consultation or
Completed. It reopens a Cancelled Visit as Checked In.

Not stored yet: `visitMode`, `visitClassification`, `clinicianName`, `department`,
`patientClass`, `tokenNumber`, `facilityCode`, `appointmentSourceId`,
`doctorAppointmentSourceId`, `parentVisitSourceId`, `isTemporary`.

## Failures

Ably keeps each message in the queue until the worker settles it:

| Result                                                                                         | What the worker does                                          |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Applied, or skipped as stale                                                                   | Acknowledges it, and Ably removes it                          |
| Retryable: the database threw, or conflicts outlasted three attempts                           | Waits 5 seconds and returns it to the queue to try again      |
| Permanent: invalid content, an unknown Patient or Doctor, a second Active Visit, wrong channel | Rejects it to the Ably dead letter queue `<appId>:deadletter` |

A message that stays unacknowledged while the worker is down waits in the queue for the queue's
TTL (60 minutes by default). Past that, or when the queue is full, Ably moves it to the dead
letter queue, which has a TTL of its own. To recover a dead-lettered Visit, fix the cause (add
the Patient or Doctor) and have the Source System publish the Source Visit again with a higher
`sourceVersion`.

## Ably setup

The Source System owns the Ably app, the channel, the queue and its queue rule. The EMR team
needs from it:

1. An API key that can consume the queue. Ably uses the key as the AMQP login: the part before
   the colon is the user name and the part after it is the password. Set it as `ABLY_API_KEY`.
2. The queue name (`<appId>:<queue>`) for `ABLY_VISIT_QUEUE`, and its AMQP endpoint from the
   queue's page in the Ably dashboard for `ABLY_QUEUE_ENDPOINT`. Queues are tied to one region,
   so the host must be that region's.
3. The channel that the queue rule routes from, for `ABLY_VISIT_CHANNEL`.
4. The queue rule's format: **JSON**, not MessagePack. The worker reads both enveloped and
   non-enveloped messages.
5. An agreement that each change is published with the envelope above as JSON, an Ably message
   `id` of `<sourceId>:<sourceVersion>` (Ably drops a duplicate publish), a `sourceVersion` that
   grows with every change, and times in the Tenant's local wall-clock time.

To test, have the Source System publish one Source Visit for a Patient and Doctor that exist in
the EMR, and watch the worker log a `created` line.
