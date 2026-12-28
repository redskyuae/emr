@AGENTS.md

# EMR — Multi-Tenant Hospital Management System

API-first hospital management platform. A **Tenant** is a hospital group (e.g., Apollo Hospitals). Each tenant contains one or more **Facilities** (hospitals, clinics, labs). All clinical and operational data is scoped to a tenant via row-level isolation.

## Stack

| Layer           | Tool                              |
| --------------- | --------------------------------- |
| Framework       | Next.js 16.2.10 (App Router)      |
| Language        | TypeScript                        |
| Database        | PostgreSQL via Drizzle ORM        |
| Validation      | Zod v4                            |
| Auth            | BetterAuth (Organizations plugin) |
| Styles          | Tailwind CSS v4                   |
| UI components   | shadcn/ui (themed; added on use)  |
| Animation       | GSAP + @gsap/react                |
| Package manager | Bun                               |

## Frontend

All UI work follows the design system in `DESIGN.md` (Microsoft Fluent-inspired, shadcn/ui, deep blue primary) — read it before building or changing any UI.

Key facts:

- Themed shadcn components live in `components/ui/` (do not fork them). Only components in use are kept: add one with the shadcn CLI when a screen first needs it; domain composite in `components/{brand,marketing,auth}/`. Page-specific React components under `app/` must live in the route-local `_components/` directory. Design tokens live only in `app/globals.css`.
- `LOGIN_LOGO_VARIANT` selects `dhathri-ayurvedic`, `dhathri-gram`, or `none` throughout the UI. Shared brand data lives in `components/brand/brand-config.ts`; `BrandProvider` carries the server-selected variant to client components. Use `Logo` or `LogoMark` for new visual brand placements rather than reading the environment variable in client code.
- `AUTH_SHOW_CREATE_WORKSPACE_LINK` and `AUTH_SHOW_BACK_TO_SITE_LINK` independently enable the optional links on auth screens. Both are hidden unless set to `true`.
- `SIDEBAR_APPOINTMENTS_ONLY` defaults to enabled. Set it to `false` to restore the full sidebar; the reduced sidebar shows the Appointment Dashboard, Appointments, booking resources and their Masters, plus Visits and Previous Visits, Billing Masters > Charge Items and the Audit Log (All Audit Events and User Audit Events), subject to the usual permissions. This changes navigation visibility only, not route authorization.
- `SIDEBAR_SHOW_VISITS=true` adds Reports (with `report:read`) and Visit List (when demo pages are on, with Visit permission) to the reduced sidebar. It defaults to hidden and has no effect when the full sidebar is enabled.
- `GET /api/v1/appointments/settle` is a daily job (`vercel.json`, authorized by `CRON_SECRET`; without that variable it does not run) that marks missed Appointments No Show. A Procedure Appointment follows the Treatment Session it booked: any new write that starts, completes or releases a Patient Treatment Plan Session must call `appointmentStatusSyncRepository.syncAppointmentsForSessions` in the same transaction. See the update in `docs/adr/0030-visit-transitions-drive-appointment-system-status.md`.
- Uploaded files on Patients (Patient Documents) and Visits share the components in `components/clinical/` (`DocumentList` with its small previews, `DocumentPreviewDialog`, `DocumentUploadButton`, `PendingDocumentsCard`). Patient Documents use the existing Patient Permissions; see `docs/adr/0055-patient-documents-are-separate-from-visit-documents.md`. Create Visit looks up the Patient's Active Visit (`GET /api/v1/visits/active`) when the Patient is selected and again on Confirm Patient; check-in still enforces the rule.
- `ANALYTICS_ENABLED=true` with `POSTHOG_PROJECT_KEY` (and optionally `POSTHOG_HOST`, default PostHog Cloud EU) turns on product analytics for the whole deployment; it is off otherwise and then nothing is sent. Every Analytics Event is declared in `lib/analytics/catalogue.ts` and sent through `captureAnalyticsEvent` (browser); never call PostHog directly. Read `docs/analytics.md` before adding one: no Patient data, record ids, money amounts or typed text ever leave the system.
- `ENABLE_DEMO_PAGES=true` enables the static-data demo pages: `/visit-list`, `/billing-counter`, and `/visits/[id]/assessment`. They default to `notFound()` and are hidden from the sidebar, and they show `DemoDataBanner` when enabled. Keep it off in production. Remove a page from the gate only once it reads real data through the API.
- `/reports` holds the Consolidated Patient Report card, which opens `/reports/consolidated?patient=&from=&to=`; that page reads real data from `GET /api/v1/patients/{id}/consolidated-report`. Reports is an ordinary page shown with `report:read`, not a demo page.
- Pages: marketing in `app/(marketing)/`, auth in `app/(auth)/` (login, signup), and authenticated clinical/app pages in `app/(protected)/`. New protected pages must go in `app/(protected)/`; do not create another protected route group for app pages. Signup is wired to public Tenant Provisioning; login is wired to public sign-in and selects the active Tenant before entering the app. The app shell requires a valid Session and uses sign-out to end the current Session.
- Screens that were once open to every signed-in user each have their own Permission: `dashboard:read`, `previous-visit:read`, `report:read`, `visit-document:read|upload|delete`, `visit-diagnosis:read|update`, `patient-chart:read`, `patient-timeline:read`, `appointment:cancel|reschedule|export` and `doctor-slot:read`. The sidebar/screen and the API both enforce them, except `dashboard:read` and `previous-visit:read`, which gate screens over the shared Appointment and Visit list endpoints. Migrations `0085` and `0086` grant them to existing Roles that already reached those screens through an older Permission, so no Role loses access it had through a screen; a Role with no Appointment or Visit Permission at all, which could only call those APIs directly, needs a manual grant in the Role editor. `appointment:update` (Edit Appointment) came later: migration `0098` grants it to every Role that can book, and `appointment:delete` to the Tenant Admin Role alone.
- After sign-in with no specific `next` page (or `next=/dashboard`), `getHomePathForUser` in `app/lib/auth-route-guards.ts` picks the landing page: a user with the Doctor Role and `visit:read` goes to `/visits`; everyone else goes to `/dashboard` with `dashboard:read`, or else to the first of `/visits`, `/appointments` or `/patients` they can open. `ExistingSessionGate` uses the same rule.
- A user with the Doctor Role (`hasDoctorRole`) gets a Doctor view whatever their Permissions: the sidebar hides Book Appointment, Doctors and every Masters menu (navigation only; the read Permissions stay because their screens use them for lookups); `/visits` lists only the Visits of the Doctor linked to them (`user.doctorProfile` from `/api/v1/me`) without a Doctor filter, and shows a notice instead when no Doctor is linked; and signing the consultation returns them to `/visits`. The Visit list API itself is not scoped, because a Patient's Visit history from other Doctors still shows on their screens. Appointments are different: every read under `/api/v1/appointments` is limited on the server to the Doctor's own (`resolveAppointmentDoctorScope`; any new Appointment read there must apply it), except for a Tenant Admin (`isTenantAdmin`), who has every option on every Appointment, and only the Doctor of an Appointment or a Tenant Admin may set its Treatment; see `docs/adr/0057-a-doctors-appointments-are-scoped-by-the-api.md`. An In Consultation Visit with a Clinical Note its Doctor wrote and signed shows as Doctor Signed (see `CONTEXT.md`).
- Dates and times follow the Tenant Time Zone (`CONTEXT.md`, ADR 0026), never the browser's. Signup asks for it (starting from the browser's zone); only the Tenant Owner changes it, on `/tenant-profile`, which the sidebar shows to the Tenant Owner alone (`ownerOnly`, in the full and reduced sidebar). In client code, format every instant with `timeZone: useTenantTimeZone()` and work out "today" with `todayDisplayDate(now, timeZone)`/`tenantTodayStart(timeZone)`; never call `toLocale*String` or `Intl.DateTimeFormat` on an instant without a `timeZone`, nor use `toISOString().slice(0, 10)` for today. The fallback zone is `DEFAULT_TENANT_TIME_ZONE` in `lib/tenant-time-zone.ts`; do not hard-code `Asia/Kolkata`.
- Sign-in and signup mark the current browser tab in `sessionStorage` after creating a Session. `TabSessionGate` protects the app shell and onboarding; `ExistingSessionGate` handles a cookie Session found at `/login` or `/signup`. Without a tab marker, these gates revoke that Session before showing login. Explicit sign-out clears the marker. Any new flow that creates a Session must mark the tab before navigating to protected UI. Browsers do not reliably report tab closure, so revocation happens on the next launch of a fresh tab; a browser that restores a closed tab's `sessionStorage` may also restore its marker.
- `IDLE_TIMEOUT_ENABLED=true` turns on automatic sign-out after inactivity for the protected app shell only; it is off unless set to `true`, and then `IdleSessionGuard` is not mounted and the login page ignores `?reason=idle`. `IDLE_TIMEOUT_MINUTES` (whole minutes from 2 to 1440; anything else falls back to the default `10`) sets its length. `IdleSessionGuard` shows a 60-second warning before the timeout and then signs out through `useSignOut`, redirecting to `/login?reason=idle`. `SignOutSync` is always mounted in the app shell, flag or not, so a manual or idle sign-out in one tab signs out the others. Activity and sign-out are shared across tabs through `localStorage` (timestamps and a reason only, never tokens) in `app/lib/idle-session.ts`. Only direct user input counts as activity, never API polling or a page load: login and onboarding completion record a fresh time (only while `IDLE_TIMEOUT_ENABLED=true`, so enabling it later finds no outdated time), successful sign-out clears it, and the guard signs out on mount when the stored time is expired, and starts (and stores) the clock from now when no time is stored. Any new flow that enters the app shell from outside must call `recordActivity`.
- Animations use GSAP via the data-attribute pattern in `components/marketing/marketing-animations.tsx`; always respect `prefers-reduced-motion`.
- Every `app/**/page.tsx` outside `app/api/` must have a sibling `loader.tsx` that imports and renders `Skeleton` from `@/components/ui/skeleton`. When a page or route-local `_components/` file changes, update that route's `loader.tsx` in the same change so the skeleton stays page-shaped.

### Screen composition

Every non-trivial page is composed from small, single-responsibility files under its route directory. Do not let a page implementation grow into one giant client component. Follow this structure (see `app/(protected)/identity-access/roles/` as the reference implementation):

```
{route}/
├── page.tsx                    # server component; renders the container, no business logic
├── loader.tsx                  # Skeleton (see loader rule above)
├── _components/
│   ├── {feature}-page-impl.tsx # thin container: composes children, owns URL-derived open/close state
│   ├── {component}.tsx         # presentational / feature components (a component + its skeleton may share a file)
│   ├── _sheets/                # every Sheet (slide-over) shell lives here
│   │   └── {thing}-sheet.tsx
│   └── _modals/                # every Dialog / AlertDialog shell lives here
│       └── {thing}-dialog.tsx
└── _utils/                     # pure TypeScript only — no JSX, no React hooks
    ├── {feature}-form-schema.ts
    └── {helpers}.ts
```

- **`_sheets` / `_modals` hold the shell only.** A sheet or dialog is self-contained: it owns its form state and its own mutations. Reusable sub-parts it composes (e.g. a permission matrix) stay in `_components/` root, not nested inside the shell. The container passes only open-state, mode, and the target entity down.
- **`_utils` is pure.** Only framework-free functions and the form's Zod schema go here. Anything that renders or uses a hook is a component, not a util. Utilities shared across the whole app still belong in `lib/`, not a route `_utils/`.
- **Types are co-located**, not centralized in `_utils`. A type lives in the component that owns it; a type shared across sibling components is exported from its primary component file (e.g. `PermissionSection` from `permission-matrix.tsx`).
- **No speculative exports.** Don't `export` a component, hook, type, or helper until something actually imports it — keep it module-private (no `export` keyword) until a real consumer exists, and add the `export` in the same change that adds the first importer. An export with no importer is dead surface area. This applies to all React/TS code, not just screens; where a more specific skill once said to export ahead of need (e.g. query read hooks), this rule overrides it — export only the flavor a consumer uses.
- **Forms use `react-hook-form` + `zodResolver`** with a dedicated client-side Zod schema in `_utils` (separate from the API schema, which stays the server contract). `mode: 'onTouched'` to match the forgiving-forms rule in `DESIGN.md`; map server errors back with `setError`. See `docs/adr/0009-client-forms-use-react-hook-form.md`.
- **Required-field asterisks come from the API contract for that operation**, not from an ad-hoc decision. Read required-ness from the request DTO / Zod schema (e.g. `SaveRoleRequest`/`createRoleSchema` vs `UpdateRoleRequest`/`updateRoleSchema`) so a field that is optional or absent in the contract gets no asterisk. Render the asterisk as inline `FieldLabel` children — do **not** fork the themed `FieldLabel` in `components/ui/` — mark it `aria-hidden` and set `aria-required` on the input.
- **Sheet / dialog open-state lives in the URL via `nuqs`**, not `useState`, so the view is deep-linkable and survives refresh. Use one param to drive the whole surface (e.g. `?role=new` for create, `?role=42` for edit, absent for closed); the container derives mode from it and resolves the entity from already-loaded query data. `page.tsx` does not read `searchParams` for this. See `docs/adr/0010-sheet-and-dialog-state-in-url-via-nuqs.md`.

## Architecture: CQRS + Repository + Validation

Every API module follows this pattern — no exceptions:

```
app/
├── db/
│   └── schema/{entity}.ts              # Drizzle table definition
└── api/
    ├── v1/{module}/route.ts            # Next.js route handler (thin)
    ├── v1/{module}/types.ts            # Public API request/response contract types
    └── lib/
        └── modules/{module}/
            ├── schemas/{module}-schema.ts   # Zod schemas + inferred types
            ├── validator/                   # Validation functions (schema + repository-backed checks)
            ├── commands/                    # Write operations (one file per command)
            ├── queries/                     # Read operations (one file per query)
            └── repository/                  # All DB access (Drizzle queries)
```

**Route handlers are thin.** Parse HTTP input → call command/query → return NextResponse. No business logic in route files.

**API contract types live beside routes.** Every `app/api/v1/**/route.ts` must have a sibling `types.ts` that exports the public success request/response contract types for that route. `route.ts` must not define/export those contracts inline; import response types from `./types` with `import type` when typing `NextResponse.json<T>()`. `types.ts` must be type-only: no runtime code, no functions/constants, and no `next/server` imports. It may import schema-derived or domain types with `import type`, and may use `z.infer`/`z.input` when that is the clearest contract. Request types describe the raw JSON body clients may send. Success response types describe the server in-memory shape returned by handlers; 204 No Content routes use `void` response types. Error response contracts are not exported per route unless a task explicitly standardizes them.

**Commands validate first.** Every command calls its validator before performing writes. A command that skips validation is a bug.

**Validators own all operation validation.** Files under `app/api/lib/modules/*/validator/**/*.ts` are not limited to Zod parsing. Validators should wrap Zod schema parsing and may also call repository functions for DB-level checks such as existence checks before update/delete operations and uniqueness checks before create/update operations. Validators must still return `ValidationResult<T>` and must not write Drizzle queries directly.

**Queries never mutate.** Query functions are read-only. If you find yourself writing an INSERT inside a query, move it to a command.

**Repositories own all SQL.** Never write Drizzle queries outside a repository file. When validators need DB-level validation, add or reuse repository read functions and call those from the validator.

**Delete methods are named `delete{Entity}`, not `softDelete{Entity}`.** Soft delete is the default removal semantics for tenant-scoped domain and master-data tables, so the repository method is named `delete{Entity}` (e.g. `deleteRole`) even though it flips the `isDeleted` flag rather than removing the row. Do not introduce `softDelete`-prefixed names. True hard deletes that physically remove rows (`db.delete(...)`) are the named exception and exist only for transient auth/session/provisioning data (e.g. `deleteSession`, `deleteAuthUser`, `deleteTenantArtifacts`). See `docs/adr/0012-delete-repository-methods-are-soft-delete-by-default.md`.

## Result types

All commands, queries, and validators return discriminated unions from `app/api/lib/utils/types.ts`. Always use these — never throw or return raw data:

```ts
CommandResult<T>; // { success: true; data: T } | { success: false; errors: string[] }
QueryResult<T>; // success variant + optional { data: T[]; total: number } for paginated
ValidationResult<T>; // { success: true; data: T } | { success: false; errors: string[] }
Paginated<T>; // { data: T[]; meta: { total, totalPages, pageSize, pageNumber } }
```

## API validation messages

Keep API error strings exact when a task specifies them. For Global Reference duplicate checks, include the submitted field value in the error, e.g. `Nationality name Indian already exists.` and `Nationality code IND already exists.` Invalid ID validators should return the task's exact entity wording, e.g. `Nationality abc is Invalid.`.

## Multi-tenancy — critical rule

Every table that holds tenant-scoped data MUST have a `tenantId` column. Every repository query MUST filter by `tenantId`. There are no exceptions. A query that omits the tenant filter leaks cross-tenant data.

`tenantId` is resolved from the BetterAuth session (Organizations plugin). Route handlers extract it from the session and pass it into commands/queries. It never comes from the request body.

## Auth infrastructure

BetterAuth is configured in `app/lib/auth.ts` and mounted at `app/api/auth/[...all]/route.ts`. The BetterAuth Organizations plugin uses generated `organization` tables internally, but project code should continue to use the domain term **Tenant**.

There is no Platform Admin role in the domain. When Tenant Provisioning creates a Tenant, the signup user becomes the Tenant Owner. Tenant ownership is represented through BetterAuth organization membership.

Tenant creation happens only through public signup/Tenant Provisioning. Tenant management APIs are Tenant-scoped. Do not expose a global Tenant list endpoint or an authenticated create-Tenant endpoint. Tenant Owners may update Tenant display details and deactivate or reactivate their Tenant. Any authenticated Tenant member may read that Tenant's basic profile by ID.

`session.session.activeOrganizationId` is the auth-layer source of `tenantId`. Route handlers resolve it through the session helpers (`requireTenantSession`, `requireTenantAdminSession`, `requireTenantPermissions`); no route accepts a request-provided `tenantId`.

## Lessons Learned

Read `lessons.md` for documented architectural solutions and historical bug fixes. For example, `lessons.md` explains how to properly add unique constraints to tables with soft deletes.

## Adding a new module

1. Define the Drizzle table in `app/db/schema/{entity}.ts`, include `tenantId`. If the table requires unique fields, read `lessons.md` for the correct implementation using partial unique indexes. Export the table variable **without** a `Table` suffix: `export const appointmentCancelledReason = pgTable(...)`. Every consumer (other schema files or repositories) must import it with an `as xxxTable` alias: `import { appointmentCancelledReason as appointmentCancelledReasonTable } from ...`. Auth tables in `auth.ts` are excluded from this convention. See `docs/adr/0015-schema-table-export-naming.md`.
2. Run `bun run db:generate` to generate the migration, then `bun run db:migrate`
3. Create `app/api/lib/modules/{module}/schemas/{module}-schema.ts` — Zod schema + exported types, **and `schemas/{module}-schema.unit.tests.ts`**
4. Create repository in `repository/` — exports a plain object of async functions, including reads needed by validators, **and `repository/{module}-repository.integration.tests.ts`**
5. Create validator(s) in `validator/` — one function per operation, performs Zod parsing plus any repository-backed existence/uniqueness checks, returns `ValidationResult<T>`, **and `validator/{module}-validator.unit.tests.ts`**
6. Create command(s) in `commands/` — validate → repository write → return `CommandResult<T>`, **and `commands/{module}-commands.unit.tests.ts`**
7. Create query/queries in `queries/` — repository → return `QueryResult<T>`, **and `queries/{module}-queries.unit.tests.ts`**
8. Create `app/api/v1/{module}/route.ts` — HTTP parsing, call command/query, NextResponse (add route unit tests only if the adapter logic is non-trivial)
9. Tests are not optional and not a follow-up — write each test file in the **same change** as the code it covers, following the patterns and worked examples in `docs/backend-testing.md`. The whole suite (`bun run test`) and `bunx tsc --noEmit` must stay green before the task is done.
10. Update the Swagger/OpenAPI documentation for every API surface you add or change. Keep the docs in sync with the route path, HTTP method, request body, query/path parameters, response schemas, status codes, auth requirements, and error responses. Every new or changed API operation must include realistic examples for successful requests and responses, plus relevant validation/conflict/not-found error examples.

## Swagger/OpenAPI documentation

The public API documentation lives at `/swagger`. Any agent building, changing, or removing APIs must update the Swagger/OpenAPI source before finishing the task. Treat Swagger updates as part of the API change, not as optional follow-up work.

When updating Swagger/OpenAPI docs:

- Use the canonical domain terms from `CONTEXT.md` exactly.
- Document all path parameters, query parameters, request bodies, response schemas, status codes, auth/session requirements, and common error shapes.
- Include proper examples for each operation. Examples should be realistic EMR data, show transformed fields where applicable (for example uppercased codes), and cover both success and important failure cases such as validation errors, conflicts, not found, unauthorized access, and invalid JSON.
- Keep tenant-scoped APIs explicit that `tenantId` is resolved from the authenticated Session, never from the request.
- If the implementation changes validation messages or response envelopes, update Swagger examples in the same change.

## Database commands

```bash
bun run db:generate   # generate migration from schema changes
bun run db:migrate    # run pending migrations
bun run db:deploy     # check + migrate (use in CI/prod)
bun run db:push       # push schema directly (dev only, no migration file)
bun run db:studio     # open Drizzle Studio
```

## Dev commands

```bash
bun run dev           # start dev server
bun run build         # production build
bun run lint          # ESLint
bun run format        # Prettier (write)
bun run format:check  # Prettier (check only)
```

## Style Guide

### Code Formatting: Pyramid Structure

Type definitions, object literals, and object exports should be ordered by line length (shortest to longest) to create a visual pyramid structure. This improves readability by establishing a natural visual hierarchy.

**Examples:**

Object literals:

```ts
const columns = {
  id: table.id, // 2-char key
  name: table.name, // 4-char key
  code: table.code, // 4-char key
  tenantId: table.tenantId, // 8-char key
  createdOn: table.createdOn, // 9-char key
  description: table.description, // 11-char key
};
```

Object exports:

```ts
export const repo = {
  getAll,               // short
  create,               // short
  update,               // short
  delete,               // short
  findByName,           // medium
  findByCode,           // medium
  seedDefaults,         // longest
};
```

**When to apply:** All new code, all directories. Refactored API modules should follow this pattern. Only comment on violations if asked — this is a style preference, not a hard requirement.

## Domain reference

See `CONTEXT.md` for the canonical glossary of domain terms. Use those terms exactly — do not introduce synonyms.

## Backend testing policy

**Read `docs/backend-testing.md` before adding or changing backend tests** — it is the example-rich,
copy-pasteable companion to this policy, with a full worked example for every layer (schema, validator,
command, query, repository integration), the cross-cutting patterns (`vi.mocked`, repository
`Promise<Entity | undefined>` return types, injected collaborators, outcome unions, wrapped `23505`
mapping), and a table of which existing module to copy for each module shape. This section is the
binding _what_; that guide is the _how_.

Backend API/module changes must include colocated Vitest tests that exercise behavior through the public module interface, written in the same change as the code they cover. See `docs/adr/0016-backend-modules-ship-with-colocated-tests.md` for the decision and rationale. Use explicit imports from `vitest`; Vitest globals are disabled. Test names must be readable and start with `should ...`.

Use these filename suffixes (the word **`tests` is plural** — `*.unit.test.ts`, `*.test.ts`, and `*.spec.ts` are **silently ignored** by Vitest and never run):

- `*.unit.tests.ts` for mocked or pure backend unit tests.
- `*.integration.tests.ts` for DB-backed repository integration tests.

Required coverage for new or changed backend modules:

1. Schema unit tests are mandatory for backend module schemas: required fields, trimming/transforms, boundary limits, and exact validation messages where specified.
2. Validator unit tests are mandatory: schema failure behavior, repository-backed existence/uniqueness checks, no repository calls when schema parsing fails, `ValidationResult<T>` shape, and `status` propagation.
3. Command unit tests are mandatory: validator is called first, repository writes are not called on validation failure, repository success maps to `CommandResult<T>` success, and known database constraint failures such as Postgres `23505` map to clean conflict errors where applicable.
4. Query unit tests are mandatory: validate tenant/id/list params, avoid repository calls on validation failure, and return `QueryResult<T>` shapes correctly.
5. Repository integration tests are mandatory for repositories: tenant isolation for tenant-scoped data, soft-delete filtering, create/update/delete/read behavior, database uniqueness constraints including partial unique indexes, case-insensitive uniqueness where relevant, and pagination/search behavior where relevant.
6. Route handler tests are required when HTTP adapter logic is non-trivial: auth/session handling, invalid JSON handling, status-code/message mapping, and query/path parameter parsing. Do not duplicate all command/query behavior in route tests.

Unit tests should use Vitest module mocks for collaborators rather than dependency-injection refactors unless the production design already calls for one. Repository integration tests use a real PostgreSQL database and require `TEST_DATABASE_URL`; the database name must include `test` because integration setup truncates known app/auth tables with `RESTART IDENTITY CASCADE` before each test. Run `bun run test:db:migrate` before local integration tests; migrations are intentionally not run automatically by Vitest setup.
