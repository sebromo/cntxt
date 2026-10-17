# CNTXT Migration Status

**Audit date:** 2026-10-17  
**Overall status:** PARTIAL; not ready for production cutover.

## Executive Diagnosis

The React/Vite frontend and a Node.js 22 + Express API are implemented and work locally against PostgreSQL. Better Auth sessions, relational project persistence, versioned schema migrations, and Docker scaffolding exist. Academic groups, teachers, students, and enrollments are managed through a validated institutional CSV import and PostgreSQL admin corrections; academic authorization uses explicit identity links rather than email matching. The Worker remains deployable during transition.

The platform-neutral HTTP handler, repository, migrations, and academic import/admin services now live in `packages/backend`; `apps/worker` is a thin Cloudflare adapter, and the Node API no longer imports Worker source or Cloudflare types. Scheduled academic Sheets synchronization and the two legacy administrative export flows have been removed from the Node/Worker runtime. Remaining gates are the 50k-row import performance measurement, Better Auth database integration, real Google OAuth if required, and demonstrated Docker, backup/restore, and Linux cutover. Historical data provisioning remains explicitly operator-managed and outside this branch.

The current branch is `cntxt_cloudflare`, with pre-existing uncommitted migration changes. Those changes were preserved. The original Apps Script implementation is available on the repository's `main` history and in the sibling `EnCntxt_CloudFlare` clone; installed Apps Script triggers, production exports, and deployment settings cannot be verified from repository files alone.

## Evidence Snapshot

| Area | Observed result | What it does and does not prove |
| --- | --- | --- |
| Local runtime | The Node API served the protected `/__ops/migrations` `seed-inspect` action with HTTP 200 after backend extraction. | Node routes, the backend Sheets reader, and read-only PostgreSQL aggregate query work together locally. No writes were made. |
| Authentication | Password sign-in returned the institutional teacher identity; authenticated reads succeeded; no-session API read returned 401. | Better Auth password mode works locally. Google OAuth redirect/callback is unconfigured and untested. |
| API reads | Context, catalogs, enrollment, project lookup, and health returned expected responses. | Read path and resource scoping for the exercised account; not full regression coverage. |
| Academic administration | Five isolated PostgreSQL import tests passed; admin route tests passed for denied and allowed access. CSV parser tests passed. | Covers staging/apply, cancellations, retained absent enrollments, preview staleness, override discrepancies, and teacher assignment conflicts. The opt-in 50k-row benchmark timed out and provides no valid timing or memory result. |
| Project write | A labeled test project was created in ME0017 Group 001 and reread successfully. Invalid project/draft payloads were rejected without persistence. | Manual local proof, not an isolated-database integration test. The test project is the sole project row observed in this local database at audit time. |
| PostgreSQL seed | Node `seed-inspect` reported source and database counts match: 83 catalogs, 2,875 groups, 10,537 students, 44 curricula. It also found 100 unassigned groups and 18 teacher-data/assignment conflicts in source. | Read-only source access and aggregate parity for this local snapshot. No synchronization write was run and no PII was returned. |
| Local database | Seven app migrations; 2,875 active groups; 44 active curricula; one project (the labeled test project); zero drafts. | Local database only; not production inventory. Partial curriculum coverage is intentional test data, not a migration defect. |
| Automated checks | Passed all workspace typechecks/builds and 50 non-database tests (4 shared, 29 backend, 11 API, 6 Worker). | PostgreSQL integration suite is opt-in and was not run: `AUTH_TEST_DATABASE_URL` is unset. The local app role lacks `CREATEDB`; no test writes were sent to the application database. |
| Container operations | Docker/Compose is not installed in this environment. Compose YAML parses successfully after this audit's edits. | Images, Nginx configuration, container health, and Compose deployment remain unverified. |
| Production operations | No verified backup/restore, production data reconciliation, or cutover/rollback was performed. | These are release blockers, not assumed successes. |

## Architecture Diagrams

### Legacy Application

```mermaid
flowchart LR
  U[Teacher browser] --> H[Apps Script Web App / HtmlService]
  H --> R[google.script.run RPC]
  R --> A[Apps Script functions]
  A --> D[(Legacy data store; not connected by this branch)]
  A --> S[(Google Sheets: catalog and enrollment sources)]
  X[Admin Apps Script export] --> F
  X --> O[(Google Sheets: project, curriculum, enrollment reports)]
  A -. CacheService / PropertiesService .-> C[Apps Script cache and properties]
```

### Current Transitional Implementation

```mermaid
flowchart LR
  U[Browser] --> W[React / Vite]
  W -->|same-origin API or Vite proxy| E[Express adapter]
  E -->|direct package dependency| H[packages/backend]
  H --> R[PostgreSQL repository]
  R --> P[(PostgreSQL cntxt schema)]
  B[Better Auth] --> P
  A[Authorized academic administrator] -->|institutional CSV upload| E
  E -->|staging, preview, transactional apply| P
  E -->|manual corrections and audit| P
  CF[Optional retained Worker] --> WA[apps/worker adapter]
  WA --> H
  WA -->|maps Hyperdrive to DATABASE_URL| P
```

The Node process does not require a Cloudflare Worker runtime or Hyperdrive binding and owns its application dependency through `packages/backend`. Only the optional Worker adapter knows about Cloudflare bindings. The application has no legacy data-store client. PostgreSQL is the operational store for academic groups, teachers, students, enrollments, and manual corrections. There is no scheduled academic Sheets refresh; a token-protected seed action remains available only in the migration environment.

### Target Independent Linux Deployment

```mermaid
flowchart LR
  U[Teacher browser] --> RP[Optional TLS reverse proxy / tunnel]
  RP --> WEB[Static React/Vite web container]
  WEB --> API[Node.js / Express modular monolith]
  API --> AUTH[Better Auth sessions and resource authorization]
  API --> SVC[Application services]
  SVC --> REPO[PostgreSQL repositories]
  REPO --> PG[(PostgreSQL)]
  ADM[Authorized academic administrator] -->|institutional CSV and corrections| API
  API --> PG
  CF[Cloudflare infrastructure] -. optional network edge only .-> RP
```

In the target, HTTP routes call application services; services own use cases and transactions; repositories own persistence; Google adapters/jobs own external synchronization. Neither Apps Script, legacy data-store clients, Worker code, nor Cloudflare bindings are required for normal operation. Google Sheets and OAuth remain explicit external integrations, not deployment platforms.

## Functional Status

The full flow-by-flow table is in [MIGRATION_MATRIX.md](MIGRATION_MATRIX.md). Backend ownership is now separated from the Worker. The remaining application gaps are:

1. **External auth:** password mode is verified. Google OAuth requires operator-owned Google Cloud client configuration and a real callback test if Google sign-in is required.
2. **Release operations:** isolated DB integration tests, reproducible Compose execution, backup/restore, and rollback have not been demonstrated.

## Data and Integration Strategy

| Entity / flow | Source of truth before cutover | Target source of truth | Current migration behavior | Required cutover control |
| --- | --- | --- | --- | --- |
| Catalogs | Google Sheets bootstrap snapshot | PostgreSQL operational store | A token-protected migration-only seed action can read six catalog tabs and import to PostgreSQL. | Decide whether a post-cutover refresh mechanism is required; no scheduled Sheets sync remains. |
| Curricula / URA / ERA / IRA | Configured Google Sheets bootstrap snapshot | PostgreSQL normalized hierarchy | Migration-only seed action imports configured workbook tabs, first occurrence per course code; updates active flags. | Decide how curriculum updates will be provided after cutover; do not merge duplicate course-code tabs silently. |
| Groups / teachers / enrollment | Admin-provided institutional CSV snapshot | PostgreSQL operational store | Strict 27-column contract; disk-backed upload, staged validation and preview, then transactional apply. Admin corrections are stored as overrides and audited. | Complete the 50k-row performance and memory measurement; confirm production CSV conventions and review the first import preview before apply. |
| Classroom projects | New application writes PostgreSQL; historical records are operator-managed | PostgreSQL | New app writes relational project rows. No historical records are provisioned by this branch. | Any historical data transfer is outside this branch and is not a release gate; populate the target database through the operator's separate process if required. |
| Identity | Apps Script active-user session and institutional domain | Better Auth user/account/session in PostgreSQL; same institutional email maps to teacher | Password CLI creates/links one identity; Google provider is implemented but unconfigured. | Verify OAuth verified-email and domain restrictions, session expiry/revocation, cross-teacher authorization. |
| Reports/exports | Legacy Apps Script generated report tabs from application and institutional data | Retired from the Node application by operator direction | No Node export job or automatic PII copy will be added. | None for this migration. Reintroduction requires a new requirement and review of source, destination, and permissions. |

The application has one project-data runtime: PostgreSQL. Academic reads no longer depend on scheduled Sheets synchronization: administrators import a CSV snapshot and can correct fields through audited overrides. This branch has no connection to the former data store and does not perform historical project imports. The operator owns any separate historical-data preparation; application rollback and recovery must use PostgreSQL backups and the deployment release procedure.

Academic CSV application runs in a PostgreSQL transaction and applies only validated rows after preview confirmation. A missing row in a later CSV does not cancel an existing enrollment; cancellation must be explicit. No scheduled academic Sheets sync remains in the Node or Worker runtime. A token-protected Sheets seed action exists only when the process is explicitly placed in migration mode. Repository state cannot verify or remove separately deployed Apps Script triggers.

## Data Integrity and Authorization Invariants

- Teacher authorization resolves an explicit Better Auth user ID or provider issuer+subject link; email is contact data, not an identity fallback. Google OAuth identities must still be verified and restricted to the institutional domain.
- Group, student, and project reads/writes must be scoped to the authenticated teacher's assigned group for the configured enrollment period.
- Group identity is period + group ID; project identity is derived from operational period, teacher, course, and group. Preserve source IDs as text.
- Projects require consent, title, statement, valid catalog selections, at least one IRA and team, unique team numbers (1–999), valid context, and enrolled student assignments. PIA teams require at least one valid integration.
- A student must be enrolled in the project's group, cannot appear in multiple teams in one project, and must have a matching team number.
- Project rows and child relations are written in one transaction. Version checks reject stale concurrent updates.
- PostgreSQL foreign keys enforce project-to-group/course/teacher/catalog and team-to-enrollment relationships. Historical imports may need archived periods/groups/enrollments before these constraints can accept old records.
- The original app used cache and denormalized records; the new app uses direct PostgreSQL reads and normalized relations. Query, ordering, case, timestamp, and stale-cache behavior need equivalence tests.

## Prioritized Migration Plan

### P0: Establish a buildable, secret-safe independent deployment

**State:** Compose now includes PostgreSQL, API, and static web; API auth values are explicitly passed; `.dockerignore` excludes `.env`, local builds, and key files. Compose YAML parses. Container build/run cannot be tested here because Docker is unavailable.

**Acceptance:** a clean host can build both images, apply explicit app/auth migrations, start healthy services, complete login and same-origin API requests, and show no secret files in build context or image layers.

### Completed: Make Node own the backend

Platform-neutral routes, repositories, SQL migrations, and Sheets adapters now live in `packages/backend`. `apps/worker` delegates to that package and contains only the Cloudflare entrypoint/environment adapter. Node imports `@cntxt/backend` directly; its TypeScript project no longer includes Worker source or Cloudflare types. Backend tests moved with the implementation.

**Evidence:** workspace typecheck, 50 tests, and API/web/Worker builds passed. The Worker adapter's six route tests and the API's eleven tests pass. The PostgreSQL integration suite and container runtime remain separate, open gates.

### Operator-owned: Historical data provisioning

Any historical data extraction, transformation, or PostgreSQL loading is outside this branch and will be handled separately by the operator. The application contains no client or importer for the former data store. Before serving teachers in a new environment, the operator remains responsible for ensuring the PostgreSQL database contains the required records using their approved process.

### Completed: Retire administrative exports

By operator direction, neither legacy administrative export will be ported to Node. This avoids reintroducing the former project-data source or copying full enrollment PII into another report workbook.

**Acceptance:** the functional matrix records both flows as retired; there is no export route, job, or external write in the Node application.

### P2: Prove relational use cases in an isolated PostgreSQL database

Use the existing test DB guard and synthetic fixtures for migration reapplication, repository CRUD, project/draft create-update-resume, transaction rollback, version conflicts, catalog/enrollment constraints, integrations, and two-teacher isolation. Add browser-level smoke coverage for login and key form paths without real student data.

**Current blocker:** `AUTH_TEST_DATABASE_URL` is unset and the local application role cannot create a database. An administrator must provision a dedicated `*_test` database and grant the test role the schema privileges required by `npm run db:setup-test -w @cntxt/api`.

**Acceptance:** tests fail if a write reaches `DATABASE_URL`; all write tests use a dedicated `*_test` database; repeat runs are deterministic; all critical academic invariants have assertions.

### P2: Verify academic import and external identity

Measure the opt-in 50k-row import against a fresh dedicated PostgreSQL test database; verify elapsed time, RSS, heap, and cleanup. Review representative approved CSV previews and exercise admin corrections/audit. Configure Google OAuth only when the operator supplies a client and authorized callback.

**Current evidence/blocker:** five PostgreSQL academic import integration tests and focused admin route tests passed. The 50k-row benchmark timed out after 120 seconds and emitted no valid resource metrics. Local Google OAuth has no configured client secret/callback, so real redirect/callback validation is unavailable.

**Acceptance:** 50k-row staging completes within an agreed bound with measured memory; the authorized admin reviews and confirms an import; OAuth accepts a verified institutional user and rejects unverified/off-domain/lookalike accounts; logout and expiry revoke access.

### P3: Prove Linux operations and controlled cutover

Add and exercise database backup/restore, persistent-volume recovery, health/logging, TLS/reverse-proxy configuration, migration sequencing, version rollback, and post-cutover reconciliation. Cloudflare Tunnel/Zero Trust may be used as an edge, but must not provide CNTXT identity or replace resource authorization.

**Acceptance:** restore is tested into a clean isolated host/database; runbook recovers from a failed migration and failed release; pre/post cutover counts and project samples reconcile; old runtime remains available until rollback window closes.

## Cutover Gate

Do not call the application migration complete or retire the remaining legacy runtime until every required workflow is classified as migrated or explicitly retired; isolated regression and required external-integration tests pass; Compose deployment and backup restore are demonstrated on Linux; and the operator approves the release/rollback plan. Historical data provisioning is separately operator-managed and is not part of this branch's cutover gate.

Cloudflare Tunnel, Zero Trust, Pages, and Workers are infrastructure choices. Google Sheets and Google OAuth are application integrations only where the institution retains those workflows. Legacy data provisioning is not part of normal CNTXT runtime operation.

This status records local evidence only; it is not authorization for production writes or cutover.
