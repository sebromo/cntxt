# CNTXT — Deployment and Operations

## Portable Node.js Deployment

The current API lives in `apps/api` and runs on Node.js 22 LTS with Express. Platform-neutral routes, repositories, validation, PostgreSQL migrations, and the migration-only Google Sheets seed are owned by `packages/backend`. The optional `apps/worker` entrypoint delegates to that package and adapts Cloudflare bindings for environments that still use it. Node authentication uses Better Auth and database-backed sessions; the Worker adapter retains Google ID-token authentication for compatibility.

The Node API uses `DATABASE_URL` with the restricted CNTXT runtime role. Explicit schema commands use `MIGRATION_DATABASE_URL` with the separate migrator role. PostgreSQL integration tests use one isolated test database with separate migration and runtime URLs. The backend layer accepts a PostgreSQL connection pool or URL; only the Worker adapter maps its Hyperdrive binding to that URL. The Express process has no Cloudflare binding dependency. Versioned migrations live in `packages/backend/src/db/migrations/`; applying them is explicit and repeatable, and the API does not migrate during startup.

This guide covers deployment and operational procedures for the current Node API. The Worker adapter is optional and not required by this deployment.

```bash
npm ci
cp .env.example .env
# Set DATABASE_URL for runtime and MIGRATION_DATABASE_URL for schema commands.
# Also set BETTER_AUTH_URL, BETTER_AUTH_SECRET, AUTH_SETTINGS_ENCRYPTION_KEY,
# and GOOGLE_ALLOWED_DOMAINS for the initial administrator.
npm run db:migrate -w @cntxt/api
npm run db:migrate-auth -w @cntxt/api
npm run dev
```

The first API startup seeds one auth-settings row from environment values. Thereafter, the database settings are authoritative. `GOOGLE_ALLOWED_DOMAINS` is only a first-install seed; the admin panel can replace it with a multi-domain exact allowlist. Login methods are discovered at runtime, so `VITE_AUTH_MODE` and frontend rebuilds are not used to enable Google.

For an empty installation, use the one-time `admin:bootstrap` CLI to create the first verified password administrator; it does not depend on a teacher row or public signup. Then create a Google OAuth client of type **Web application**, enter its Client ID and write-only Client Secret in **Administration → Autenticación**, and register the redirect URI displayed there. For local development, that callback is `http://localhost:3000/api/auth/callback/google`. Keep `BETTER_AUTH_SECRET` and `AUTH_SETTINGS_ENCRYPTION_KEY` server-side; generate a separate 32-byte encryption key with `openssl rand -hex 32`, preserve it across restarts, and never put secrets in `VITE_*` variables.

The Node and Worker runtimes do not schedule academic Sheets synchronization. The protected Sheets seed action is reserved for explicit migration/bootstrap work. Use migration commands only after confirming the target database and taking a verified backup. They use the existing migration ledger and refuse to apply migrations over an untracked non-empty `cntxt` schema.

### Docker Compose

The default Compose file runs PostgreSQL, one migration job, the Node API, and the React frontend served by Nginx. The web container proxies same-origin `/api/*` requests to Express. PostgreSQL uses the persistent `cntxt-postgres` volume and publishes no host port. API and web ports bind to `127.0.0.1`; put a TLS reverse proxy in front for remote access. The API receives only the runtime `DATABASE_URL`; the migration service receives `MIGRATION_DATABASE_URL`. The opt-in `admin-bootstrap` profile runs the first-admin CLI with the migration role and is not part of normal startup. Bootstrap credentials are confined to PostgreSQL, and the frontend receives no database credentials. `.dockerignore` excludes `.env` and local secret/key files from the build context.

```bash
cp .env.example .env
# Set three independent passwords in .env: POSTGRES_PASSWORD,
# CNTXT_MIGRATOR_PASSWORD, and CNTXT_APP_PASSWORD. Generate each with
# `openssl rand -hex 32`. Also set BETTER_AUTH_SECRET, AUTH_SETTINGS_ENCRYPTION_KEY,
# GOOGLE_ALLOWED_DOMAINS, and COMPOSE_PUBLIC_ORIGIN.
docker compose up --build -d
docker compose ps --all
docker compose logs --tail=50 db migrate api
curl --fail http://localhost:3000/health
```

Set `COMPOSE_PUBLIC_ORIGIN` to the browser-visible origin (for example, `http://localhost:8080` locally or an HTTPS origin behind TLS). It seeds the canonical auth URL and allowed origin on first startup. The settings saved in PostgreSQL become authoritative afterward. For a fresh local installation, set `AUTH_BOOTSTRAP_PASSWORD` temporarily in `.env` and run `docker compose --profile admin-bootstrap run --rm admin-bootstrap admin@example.edu "CNTXT Administrator"`; the email domain must match `GOOGLE_ALLOWED_DOMAINS`. The first administrator then configures Google OAuth and additional domains in the panel. Google credentials are stored encrypted in PostgreSQL; the frontend discovers login methods at runtime. Never put secrets in `VITE_*` values.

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

The Node API uses the following configuration. `HYPERDRIVE` applies only to the optional Worker adapter.

| Setting | Purpose |
| --- | --- |
| `HYPERDRIVE` | Existing Cloudflare Hyperdrive database binding |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | Service-account credentials for reading institutional Google Sheets |
| `GOOGLE_CLIENT_ID` | Google OAuth client used to validate identity tokens |
| `GOOGLE_CLIENT_SECRET` | Optional first-install seed; the active OAuth secret is encrypted in PostgreSQL |
| `GOOGLE_ALLOWED_DOMAINS` | Initial exact email-domain allowlist seed; saved settings take precedence afterward |
| `AUTH_SETTINGS_ENCRYPTION_KEY` | Server-only 32-byte hex key used to encrypt the stored Google Client Secret |
| `BETTER_AUTH_URL` | Initial canonical API origin used to build callback URLs |
| `BETTER_AUTH_SECRET` | Random secret used by Better Auth to sign cookies and auth state |
| `ALLOWED_ORIGIN` | Initial exact frontend origin(s); saved settings take precedence afterward |
| `DATABASE_MIGRATION_TOKEN` | Token required for protected database migration operations |
| `PERIODO_MATRICULAS` | Enrollment period configuration |
| `PERIODO_OPERATIVO` | Operational period configuration |
| Google Sheets IDs | Identifiers of the institutional source spreadsheets |
| Allowed origins and domains | Frontend origin and institutional access configuration |

Secret values must be stored server-side rather than committed to the repository or exposed through frontend `VITE_*` variables. The encryption key must remain stable; losing it prevents the API from decrypting the saved Google Client Secret.

For Better Auth, register the redirect URI displayed in the admin panel. The OAuth callback is served by the API, not the frontend. Node API cookies are HttpOnly and same-site; TLS deployments use Secure cookies. API resource authorization remains separate from authentication and scopes groups/projects through explicit identity links. If the optional Worker is deployed, validate its Google ID-token audience and domain restrictions independently.

## Academic Data Imports and Seed

Academic groups, teachers, students, and enrollments are managed operationally through the administrator CSV import workflow. The protected Google Sheets seed remains available for explicit migration/bootstrap work only; neither the Node API nor the Worker schedules academic synchronization. External Apps Script triggers or other automation are outside this repository and must be checked separately if relevant. Historical project-data preparation remains an operator-managed process.

### Course Names and Aliases

`cntxt.courses.course_name` is populated from the `Asignatura` column in the enrollment source.

`AsignaturaSinonimo` is stored in `cntxt.courses.course_alias` when available. Curriculum synchronization updates curriculum records and their hierarchy but does not replace the course name.

### Institutional Teacher Emails

The authoritative teacher email source is `EmailInstitucionalDocente`.

The legacy `EmailDocente` field is not used as a fallback. The institutional email is stored in PostgreSQL as `teacher_email_institutional` and exposed through the API and shared contracts as `emailDocenteInstitucional`.

Migration 006 renamed the relevant email fields to identify their institutional purpose and cleared legacy teacher and group email values that might have originated from the ambiguous source. These fields are populated from the authoritative CSV import or an explicitly approved migration-only seed.

Project email snapshots are retained as historical project data.

### Importing Curriculum Data

`GOOGLE_SHEETS_CURRICULUM_IDS` accepts one or more spreadsheet IDs. The migration-only seed reads named tabs in workbook and tab order; each tab may contain a group of courses. If a course code appears more than once, only its first occurrence is imported, and later occurrences do not merge with or overwrite it.

The initial development import produced 49 unique course curricula.

## Database Migration Operations

Database migrations are versioned SQL files under:

`packages/backend/src/db/migrations/`

The migration mechanism records applied versions and checksums in `cntxt.schema_migrations`. Use the explicit Node CLI commands above for normal schema operations. The shared backend also exposes a protected migration-only inspection/application route when that operational mode is deliberately configured; it is not a normal application endpoint.

Migration operations require:

- `ENVIRONMENT=migration`.
- The `DATABASE_MIGRATION_TOKEN` secret.
- The appropriate migration-action header.

The `inspect` action reports database and migration state without changing the schema. The `apply` action applies pending migrations.

The development data initialization process also supports `seed-inspect` and `seed-sheets`. The inspection operation reports counts and conflicts without returning personal records. The seed operation rereads and validates the institutional sources before writing catalogs, enrollments, and curricula in a transaction.

These operations use Google Sheets as the source for catalogs, enrollments, and curricula. They do not provision historical project records.

## TLS and Network Security

For remote PostgreSQL connections, configure TLS and certificate verification according to the database provider and trust its CA. No application-wide certificate-verification exception is configured in this repository. The optional Worker uses its platform-managed Hyperdrive binding.

## Validation and Deployment

The following commands provide local validation:

```bash
npm run typecheck
npm test
npm run build
```

If the optional Worker adapter is deployed, validate it separately with `npm run deploy:dry-run -w @cntxt/worker`. Frontend deployment to Cloudflare Pages is separate from the Node API.

For each deployment, validate database permissions, schema compatibility, required institutional data, PostgreSQL integration tests, and the configured Google OAuth origins in the target environment.

The existing migration history, database health endpoint, and row counts are useful checks, but none alone establishes production readiness.

Changes to the database environment require validation against that target before deployment.
