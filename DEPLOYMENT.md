# CNTXT — Deployment and Operations

## Portable Node.js Deployment

The replacement API lives in `apps/api` and runs on Node.js 22 LTS with Express. Platform-neutral routes, repository, validation, PostgreSQL migrations, and Google Sheets synchronization are owned by `packages/backend`. The optional `apps/worker` entrypoint delegates to that package and only adapts Cloudflare bindings. Node authentication uses Better Auth, Google redirect OAuth, and database-backed sessions; the Worker retains its legacy Google ID-token adapter during transition. Do not remove or disable the Worker until the Node deployment is operationally validated.

The Node API uses `DATABASE_URL` with the restricted CNTXT runtime role. Explicit schema commands use `MIGRATION_DATABASE_URL` with the separate migrator role. PostgreSQL integration tests use one isolated test database with separate migration and runtime URLs. The backend layer accepts a PostgreSQL connection pool or URL; only the Worker adapter maps its Hyperdrive binding to that URL. The Express process has no Cloudflare binding dependency. Migration 001–007 SQL and checksums are unchanged. Applying application migrations is explicit and repeatable; the API does not migrate during startup.

See [MIGRATION_STATUS.md](MIGRATION_STATUS.md) for current evidence and open migration gates, and [MIGRATION_MATRIX.md](MIGRATION_MATRIX.md) for legacy feature coverage. The migration remains partial.

```bash
npm ci
cp .env.example .env
# Set DATABASE_URL for runtime and MIGRATION_DATABASE_URL for schema commands.
# Also set AUTH_MODE, BETTER_AUTH_URL, and BETTER_AUTH_SECRET.
npm run db:migrate -w @cntxt/api
npm run db:migrate-auth -w @cntxt/api
npm run dev
```

For local password development, set `AUTH_MODE=password` and use the application's `DATABASE_URL`; Google credentials are not needed. To expose both sign-in options, set `AUTH_MODE=both` and `VITE_AUTH_MODE=both` and configure the Google client credentials. Provision each active teacher's institutional email with the server-only `auth:provision` CLI; public sign-up remains disabled.

Create a Google OAuth client of type **Web application**. For local development, add `http://localhost:3000/api/auth/callback/google` as an authorized redirect URI. For deployment, add `https://<api-host>/api/auth/callback/google` and set `BETTER_AUTH_URL` to `https://<api-host>` (the externally visible HTTPS origin). Keep `GOOGLE_CLIENT_SECRET` and `BETTER_AUTH_SECRET` server-side; never put them in a `VITE_*` variable. Generate a distinct random Better Auth secret of at least 32 characters for each environment.

The local `.env.example` has Sheets synchronization disabled to avoid unexpected source imports. Enable it with `ENABLE_SHEETS_SYNC=true` only after providing the service account and source spreadsheet IDs. `SYNC_CRON` configures the schedule; the documented operational cadence is every six hours (`0 */6 * * *`). Use migration commands only after confirming the target database and taking a verified backup. They use the existing migration ledger and refuse to apply migrations over an untracked non-empty `cntxt` schema.

### Docker Compose

The default Compose file runs PostgreSQL, one migration job, the Node API, and the React frontend served by Nginx. The web container proxies same-origin `/api/*` requests to Express. PostgreSQL uses the persistent `cntxt-postgres` volume and publishes no host port. API and web ports bind to `127.0.0.1`; put a TLS reverse proxy in front for remote access. The API receives only the runtime `DATABASE_URL`; the migration service receives only `MIGRATION_DATABASE_URL` and the runtime role name needed to revoke access to the migration ledger. Bootstrap credentials are confined to PostgreSQL, and the frontend receives no database credentials. `.dockerignore` excludes `.env` and local secret/key files from the build context.

```bash
cp .env.example .env
# Set three independent passwords in .env: POSTGRES_PASSWORD,
# CNTXT_MIGRATOR_PASSWORD, and CNTXT_APP_PASSWORD. Generate each with
# `openssl rand -hex 32`. Also set BETTER_AUTH_SECRET and COMPOSE_PUBLIC_ORIGIN.
docker compose up --build -d
docker compose ps --all
docker compose logs --tail=50 db migrate api
curl --fail http://localhost:3000/health
```

Set `COMPOSE_PUBLIC_ORIGIN` to the browser-visible origin (for example, `http://localhost:8080` locally or `https://cntxt.example.edu` behind TLS). Compose passes it as both `BETTER_AUTH_URL` and `ALLOWED_ORIGIN`; when enabling Google OAuth, register `<COMPOSE_PUBLIC_ORIGIN>/api/auth/callback/google` as the authorized redirect URI. The production API requires `BETTER_AUTH_SECRET`; Google client ID/secret are required by the API only for `AUTH_MODE=google` or `both`. `VITE_AUTH_MODE` must match the API mode. Never put secrets in `VITE_*` values.

Compose waits for PostgreSQL health, runs application and Better Auth migrations in the single `migrate` service, and starts the API only after that service exits successfully. Both migration commands take the same PostgreSQL advisory lock; API replicas never execute DDL. A failed migration leaves the API stopped and visible as a failed dependency. For upgrades, run `docker compose up --build -d` and inspect migration and API logs. The API listens on container port 3000, emits structured JSON logs, exposes `/health`, and handles `SIGINT`/`SIGTERM` with graceful shutdown. `TRUST_PROXY` must match the actual trusted proxy/network topology. Terminate TLS at a maintained reverse proxy; forward the original host and protocol. Better Auth uses HttpOnly, SameSite=Lax cookies and enables Secure cookies when its canonical URL uses HTTPS. For a separately hosted frontend, build with `VITE_API_BASE_URL` and configure the exact API CORS allowlist.

The bootstrap role created by the official PostgreSQL image is a superuser. It remains in PostgreSQL after initialization, and its password may remain in the database container configuration; treat both as sensitive administrator credentials. The migrator owns the CNTXT database and schema but has no `SUPERUSER`, `CREATEDB`, or `CREATEROLE`. The runtime role has table DML and sequence access only and cannot create schemas or objects. The initialization script runs only for an empty data directory. Editing `.env` later does not change stored passwords or rerun initialization.

#### Existing PostgreSQL Volume

Do not delete a volume to rerun initialization. Before switching an older Compose installation, identify its original `POSTGRES_USER` and keep that role/password in `.env` so the existing server remains accessible. The earlier CNTXT Compose used `cntxt`; in that case set `POSTGRES_USER=cntxt` and retain its current `POSTGRES_PASSWORD`. Set new migrator/runtime credentials, then run the explicitly mounted, non-destructive preparation script as the existing administrator:

```bash
docker compose up -d db
docker compose exec -T db psql -U cntxt -d cntxt -f /opt/cntxt/prepare-existing.sql
docker compose up --build -d
```

Substitute the actual previous administrator and database names if they differ. The script creates missing roles, hardens their role attributes, transfers only CNTXT database/schema objects to the migrator, and applies existing and default runtime grants. It never changes an existing role password or deletes data. Ensure `.env` passwords match those stored in PostgreSQL; coordinate any password rotation separately with the DBA. Review role memberships and effective grants before cutover. Do not run this against a shared or operational database without an approved backup and explicit authorization.

#### External PostgreSQL

Use `docker-compose.external.yml` when PostgreSQL is managed outside this Compose project. It contains no PostgreSQL service and does not depend on the local database container. The DBA provisions a dedicated database and roles; set `MIGRATION_DATABASE_URL` and `DATABASE_URL` in `.env` to that same database using different roles:

```sql
CREATE ROLE cntxt_migrator WITH LOGIN PASSWORD 'MIGRATOR_HEX_PASSWORD'
NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
CREATE ROLE cntxt_app WITH LOGIN PASSWORD 'APP_HEX_PASSWORD'
NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
CREATE DATABASE cntxt OWNER cntxt_migrator;
\connect cntxt
REVOKE CREATE, CONNECT, TEMPORARY ON DATABASE cntxt FROM PUBLIC;
GRANT CONNECT ON DATABASE cntxt TO cntxt_migrator, cntxt_app;
CREATE SCHEMA cntxt AUTHORIZATION cntxt_migrator;
GRANT USAGE ON SCHEMA cntxt TO cntxt_app;
ALTER DEFAULT PRIVILEGES FOR ROLE cntxt_migrator IN SCHEMA cntxt
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO cntxt_app;
ALTER DEFAULT PRIVILEGES FOR ROLE cntxt_migrator IN SCHEMA cntxt
GRANT USAGE, SELECT ON SEQUENCES TO cntxt_app;
```

Use separate `openssl rand -hex 32` values in place of the password placeholders. Grant DML on existing CNTXT tables/sequences if the database is not fresh. The API receives no bootstrap or migrator credential. Set connection hosts reachable from containers; `host.docker.internal` maps to the Linux host gateway when PostgreSQL runs on the host.

```bash
docker compose -f docker-compose.external.yml up --build -d
docker compose -f docker-compose.external.yml ps --all
docker compose -f docker-compose.external.yml logs --tail=50 migrate api
```

### Backups and Restore

The repository does not currently automate, encrypt, retain, or verify backups. Before any production migration, configure off-host encrypted backups and retention under an operator-owned policy. The following Compose commands are a starting point for a local isolated database; **the restore procedure has not yet been executed or accepted**:

```bash
mkdir -p backups
docker compose exec -T db pg_dump -U cntxt_migrator -d cntxt -Fc > backups/cntxt.dump
docker compose exec -T db createdb -U cntxt_bootstrap -O cntxt_migrator cntxt_restore_test
docker compose exec -T db pg_restore -U cntxt_migrator -d cntxt_restore_test --no-owner --no-privileges < backups/cntxt.dump
docker compose exec -T db psql -U cntxt_bootstrap -d cntxt_restore_test -f /opt/cntxt/prepare-existing.sql
```

`pg_dump` uses the migrator, which owns CNTXT objects. Creating the temporary restore database requires the bootstrap administrator; the migrator restores into a database it owns. The final preparation command reapplies runtime grants and removes access to the migration ledger. Verify schema versions, row counts, role attributes, and runtime DML against the restore, then run the isolated integration suite. Do not restore over the active database as a test. Backups contain sensitive institutional and authentication data; encrypt and retain them off-host. The repository does not automate, encrypt, retain, or verify backups, and this restore procedure has not been accepted for production.

For a non-container Linux host, install Node.js 22 LTS, deploy the repository, have a DBA provision the migrator/runtime roles and database as described above, and configure `MIGRATION_DATABASE_URL` and `DATABASE_URL` through the service manager (not a committed `.env`). Run `npm ci`, `npm run build`, `npm run db:migrate -w @cntxt/api`, and `npm run db:migrate-auth -w @cntxt/api` as the migration operator, then start `npm start -w @cntxt/api` with only the runtime URL. The API does not mutate the schema at startup.

Local validation has applied the Better Auth schema to the configured local PostgreSQL database and exercised database-backed session lookup, expiry, and sign-out revocation. A real Google OAuth redirect/callback still requires the operator's Google client secret and the registered callback URI; it must be verified in the target Google Cloud project before cutover. These checks do not touch production data.

## Previously Recorded Cloudflare Staging Snapshot (2026-10-15)

The details in this section are historical notes from earlier Worker staging checks. They were not revalidated during the 2026-10-16 Node migration audit and must not be treated as the current production state. See [MIGRATION_STATUS.md](MIGRATION_STATUS.md) for the current local evidence and unresolved cutover conditions.

CNTXT is a React/TypeScript web application with a Cloudflare Workers/TypeScript API and PostgreSQL accessed through Cloudflare Hyperdrive.

- **Frontend:** React, TypeScript, and Vite, located in `apps/web`.
- **API:** Cloudflare Worker `cntxt-api`, located in `apps/worker`.
- **Database:** PostgreSQL, using the dedicated `cntxt` schema.
- **Database connectivity:** Existing Cloudflare Hyperdrive binding, `HYPERDRIVE`.
- **Institutional data sources:** Google Sheets.
- **Node authentication:** Better Auth Google redirect OAuth, with database-backed sessions, secure cookies in HTTPS environments, and a verified institutional-domain check.
- **Worker authentication:** Existing Google ID-token validation remains active during transition.
- **Staging frontend:** [cntxt-web-staging.pages.dev](https://cntxt-web-staging.pages.dev).
- **Production frontend:** No production Pages project is configured.
- **Worker environment:** `cntxt-api` is deployed in Cloudflare's `production` slot with `ENVIRONMENT=staging`.
- **Latest Worker version:** `312fce37-13a7-47fc-aa08-5b25030dcf59`.

The PostgreSQL database is shared with other applications. CNTXT stores its application data in the `cntxt` schema.

### Database Migration Status

Migrations 1–6 are recorded in `cntxt.schema_migrations`:

| Version | Migration |
| --- | --- |
| 1 | `initial_cntxt_schema` |
| 2 | `teacher_email_default` |
| 3 | `unassigned_teacher_groups` |
| 4 | `curriculum_hierarchy` |
| 5 | `explicit_entity_column_names` |
| 6 | `institutional_teacher_email` |
| 7 | `project_drafts` |

Migration 007, which creates `cntxt.project_drafts`, was applied to the staging database on 2026-10-15. The API and frontend draft functionality were deployed to the staging environment on the same date.

Versions 1–7 are recorded in the migration ledger. The migration endpoint inspection confirmed that the draft table and its indexes exist. This does not, by itself, establish that synchronization or all application operations are working correctly.

### Synchronization Status

An earlier Worker version produced the following PostgreSQL error during scheduled synchronization:

`column "name" of relation "catalog_items" does not exist`

The schema uses `cntxt.catalog_items.catalog_item_name`. The Worker was updated to use the current column name, and a subsequent scheduled synchronization completed with 83 catalogs, 2,875 groups, 10,537 students, and 49 curricula. The currently deployed Worker health endpoint also returns `ok`.

The latest previously confirmed database row-count estimates were:

| Table | Estimated rows |
| --- | ---: |
| `catalog_items` | 83 |
| `academic_groups` | 2,875 |
| `students` | 10,537 |
| `teachers` | 830 |
| `enrollments` | 54,999 |
| `curricula` | 49 |
| `curriculum_uras` | 49 |
| `curriculum_eras` | 190 |
| `curriculum_iras` | 944 |

These are estimates, not a replacement for checking scheduled execution logs.

Migration 006 cleared legacy teacher email values before they could be repopulated from the institutional source. The relevant current columns are:

- `cntxt.teachers.teacher_email_institutional`
- `cntxt.academic_groups.teacher_email_institutional_snapshot`

Their current population status must be verified independently.

A previous repeated migration `apply` invocation returned `column "email" does not exist`, despite the migration ledger showing versions 1–6. Applying migration 007 later returned only `[7]` and the inspection confirmed the table was created; the earlier discrepancy remains unexplained.

## PostgreSQL Requirements

CNTXT uses the `cntxt` schema exclusively. Other applications' schemas and objects are outside CNTXT's database model.

The migrator role owns the CNTXT database and `cntxt` schema so it can apply DDL without `SUPERUSER`, `CREATEDB`, or `CREATEROLE`. The API runtime role is separate and receives `CONNECT`, schema `USAGE`, table DML, and sequence usage/select only. Default privileges grant these operations on future migrator-owned objects; the migration command removes runtime access to `cntxt.schema_migrations`. Never give the API DDL privileges to make migrations succeed.

### Schema and Data Model

The database stores periods, teachers, courses, academic groups, students, enrollments, curricula, catalogs, classroom projects, and project-related teams and integrations.

The curriculum hierarchy is:

`URA → ERA → IRA`

IRA labels can repeat under different parent outcomes. Their identity therefore depends on the course and parent hierarchy, rather than on the visible label alone.

Identifiers such as `student_id`, `group_id`, and `project_id` are stored as text. Academic groups are identified by period and group identifier. Foreign keys connect enrollments, groups, students, projects, and team-related records.

Project updates use transactions and version checks to detect concurrent modifications. Historical snapshots preserve selected values associated with project records.

## Secrets and Configuration

The Worker uses the following configuration:

| Setting | Purpose |
| --- | --- |
| `HYPERDRIVE` | Existing Cloudflare Hyperdrive database binding |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | Service-account credentials for reading institutional Google Sheets |
| `GOOGLE_CLIENT_ID` | Google OAuth client used to validate identity tokens |
| `GOOGLE_CLIENT_SECRET` | Server-only secret for Better Auth's Google authorization-code flow |
| `BETTER_AUTH_URL` | Canonical externally visible API origin used to build callback URLs |
| `BETTER_AUTH_SECRET` | Random secret used by Better Auth to sign cookies and auth state |
| `ALLOWED_ORIGIN` | Exact frontend origin(s); also used as Better Auth trusted origins |
| `DATABASE_MIGRATION_TOKEN` | Token required for protected database migration operations |
| `PERIODO_MATRICULAS` | Enrollment period configuration |
| `PERIODO_OPERATIVO` | Operational period configuration |
| Google Sheets IDs | Identifiers of the institutional source spreadsheets |
| Allowed origins and domains | Frontend origin and institutional access configuration |

Secret values must be stored as Worker secrets rather than committed to the repository or exposed through frontend `VITE_*` variables.

For Better Auth, register `https://<api-host>/api/auth/callback/google` as an authorized redirect URI and set `BETTER_AUTH_URL=https://<api-host>`. The OAuth callback is served by the API, not the frontend. Node API cookies are HttpOnly and same-site; TLS deployments use Secure cookies. API resource authorization remains separate and continues to scope groups/projects by the authenticated institutional email. The retained Worker continues to validate Google identity tokens and its configured OAuth audience.

## Institutional Data Synchronization

Google Sheets is the configured source for institutional catalogs, curricula, groups, and enrollment data. Synchronization writes this data to PostgreSQL. Historical project-data preparation is outside this branch and must be completed through the operator's separately managed process if needed.

The scheduled Worker uses the cron expression currently configured in Cloudflare. During testing, the configured schedule has been `*/10 * * * *`, which runs every ten minutes. The intended regular operating schedule is `0 */6 * * *`, which runs every six hours.

The active schedule should be confirmed against the deployed Worker configuration before relying on either interval.

### Synchronization Behavior

The synchronization process validates source structure and duplicate records before writing data. Database writes are transactional, and missing source records are deactivated rather than deleted, preserving references and project history.

The synchronization is designed to update:

- Catalog items.
- Academic groups and teacher assignments.
- Students and enrollments.
- Curricula and their URA/ERA/IRA hierarchy.

A successful health check confirms database connectivity, not successful synchronization. Synchronization health must be verified through the scheduled execution logs and resulting database state.

### Course Names and Aliases

`cntxt.courses.course_name` is populated from the `Asignatura` column in the enrollment source.

`AsignaturaSinonimo` is stored in `cntxt.courses.course_alias` when available. Curriculum synchronization updates curriculum records and their hierarchy but does not replace the course name.

### Institutional Teacher Emails

The authoritative teacher email source is `EmailInstitucionalDocente`.

The legacy `EmailDocente` field is not used as a fallback. The institutional email is stored in PostgreSQL as `teacher_email_institutional` and exposed through the API and shared contracts as `emailDocenteInstitucional`.

Migration 006 renamed the relevant email fields to identify their institutional purpose and cleared legacy teacher and group email values that might have originated from the ambiguous source. These fields require successful synchronization from the authoritative source to be repopulated.

Project email snapshots are retained as historical project data.

### Importing Curriculum Data

`GOOGLE_SHEETS_CURRICULUM_IDS` accepts one or more spreadsheet IDs. Synchronization reads every named tab in each workbook, in workbook and tab order; each tab may contain a group of courses. If a course code appears more than once, only its first occurrence is imported, and later occurrences do not merge with or overwrite it.

The initial development import produced 49 unique course curricula.

## Database Migration Operations

Database migrations are versioned SQL files under:

`apps/worker/src/db/migrations/`

The migration mechanism records applied versions and checksums in `cntxt.schema_migrations`. Migration operations support inspection and application through a protected Worker endpoint.

Migration operations require:

- `ENVIRONMENT=migration`.
- The `DATABASE_MIGRATION_TOKEN` secret.
- The appropriate migration-action header.

The `inspect` action reports database and migration state without changing the schema. The `apply` action applies pending migrations.

The development data initialization process also supports `seed-inspect` and `seed-sheets`. The inspection operation reports counts and conflicts without returning personal records. The seed operation rereads and validates the institutional sources before writing catalogs, enrollments, and curricula in a transaction.

These operations use Google Sheets as the source for catalogs, enrollments, and curricula. They do not provision historical project records.

## TLS and Network Security

PostgreSQL connectivity uses the existing Cloudflare Workers VPC Service and Hyperdrive configuration.

The current configuration includes a TLS certificate-verification exception because PostgreSQL uses a self-signed certificate. Replacing that certificate with one trusted by the client and restoring certificate verification is a pending security improvement.

## Validation and Deployment

The following commands provide local validation:

```bash
npm run typecheck
npm test
npm run build
npm run deploy:dry-run -w @cntxt/worker
```

Frontend deployment to Cloudflare Pages is separate from Worker deployment.

Before a production release, the environment must have validated database permissions, applied migrations, verified institutional data sources, reconciled project data, passing PostgreSQL integration tests, and the correct Google OAuth authorized origins.

The existing migration history, database health endpoint, and row counts are useful checks, but none alone establishes production readiness.

The replacement Node service requires independent validation against its target PostgreSQL database before cutover.
