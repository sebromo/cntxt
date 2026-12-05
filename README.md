# CNTXT

CNTXT is an academic project-management platform for the
Institución Universitaria Pascual Bravo. It supports the
management of classroom projects, participating courses,
student teams, and their associated learning outcomes.

## Architecture

CNTXT is built as a TypeScript monorepo:

- **Web:** React, TypeScript, and Vite.
- **API:** Node.js 26 LTS and Express with TypeScript, backed by `packages/backend`.
- **Database:** PostgreSQL with distinct runtime and migration roles. A one-shot Compose migration service receives `MIGRATION_DATABASE_URL`; the long-running API receives only `DATABASE_URL`.
- **Authentication:** Better Auth supports institutional email/password, Google OAuth, or both on one account.
- **Institutional data:** PostgreSQL is the operational source. Administrators stage and confirm institutional CSV imports.
- **Shared package:** Common contracts and validation rules.

The migrator owns PostgreSQL schema changes; the API runtime role has DML-only access. PostgreSQL stores application data in the `cntxt` schema.

## Repository structure

- `apps/web` — Web application.
- `apps/api` — Express process, configuration, logging, and migration commands.
- `packages/backend` — HTTP handler, PostgreSQL repository/migrations, CSV import workflow, and backend tests used by Node.
- `packages/shared` — Shared contracts and validation.

## Quick Start: Clone and Run

### Requirements

- Git.
- Docker Engine with Docker Compose v2 for the all-in-one setup.
- Node.js 26 LTS and npm 10+ for development from source.

Clone the repository you have access to, then start the local stack:

```bash
git clone <repository-url> CNTXT
cd CNTXT
cp .env.example .env
```

In `.env`, set independent strong values for `POSTGRES_PASSWORD`, `CNTXT_MIGRATOR_PASSWORD`, `CNTXT_APP_PASSWORD`, `BETTER_AUTH_SECRET`, and `AUTH_SETTINGS_ENCRYPTION_KEY`. `openssl rand -hex 32` can generate each value. Keep `.env` private and do not reuse one password or key for multiple purposes. Set `GOOGLE_ALLOWED_DOMAINS` to the initial administrator's email domain(s); these are used only to seed a new installation. The defaults use password authentication and the local web origin `http://localhost:8080`.

Build and start the application:

```bash
docker compose up --build -d
docker compose ps --all
docker compose logs --tail=50 db api
curl --fail http://localhost:3000/health
```

Open <http://localhost:8080>. The one-shot `migrate` service applies application and Better Auth schema migrations before the API starts; a failed migration prevents API startup. Only the migration service receives `MIGRATION_DATABASE_URL`; the long-running API receives the restricted runtime `DATABASE_URL`. The PostgreSQL volume persists across restarts and normal upgrades; `docker compose down` does not remove it. Do not use `docker compose down -v` unless you intend to delete the local database.

This starts an empty database schema; it does not load institutional records or create an administrator. Academic use requires approved CNTXT data, an active teacher identity, and an explicitly authorized administrator. Coordinate initial data and account provisioning with the CNTXT database operator before treating a fresh installation as ready for users.

The Compose ports bind to the local machine. For remote access, point the Cloudflare Tunnel public hostname at `http://localhost:8080`; do not expose the VM ports publicly. To use an externally managed PostgreSQL database, follow the `docker-compose.external.yml` instructions in [DEPLOYMENT.md](DEPLOYMENT.md).

### Development from Source

Use Node.js 26/npm 10 and a reachable PostgreSQL database. The runtime and migration URLs must use different database roles and point to the same database. Then:

```bash
git clone <repository-url> CNTXT
cd CNTXT
cp .env.example .env
cp apps/web/.env.example apps/web/.env
npm ci
```

Set `DATABASE_URL` and `MIGRATION_DATABASE_URL` in `.env`, keep `AUTH_MODE=password` for the initial setup, and set `GOOGLE_ALLOWED_DOMAINS` for the first administrator. The web app discovers enabled login methods from the API at runtime; `VITE_AUTH_MODE` is no longer used. For source development, apply the schemas explicitly and run both development servers:

```bash
npm run db:migrate -w @cntxt/api
npm run db:migrate-auth -w @cntxt/api
npm run dev
```

Open <http://localhost:5173>. Vite proxies API and authentication requests to Express on port 3000. Run `npm run typecheck` and `npm run build` for static validation. PostgreSQL integration tests are opt-in; read [TESTING.md](TESTING.md) and configure a dedicated test database before running database-backed suites.

## Configure Google OAuth

The first API startup creates the installation auth settings row from `BETTER_AUTH_URL`, `ALLOWED_ORIGIN`, and `GOOGLE_ALLOWED_DOMAINS`. After that, the database settings are authoritative; changing OAuth credentials or domains in the admin panel does not require an API restart or frontend rebuild. The Google Client Secret is encrypted with `AUTH_SETTINGS_ENCRYPTION_KEY` and is never returned to the browser.

For an empty installation, set `AUTH_BOOTSTRAP_PASSWORD` to a strong temporary password in the private `.env`, then create the first administrator using an email in one of the initial `GOOGLE_ALLOWED_DOMAINS`:

```bash
npm run admin:bootstrap -w @cntxt/api -- admin@example.edu "CNTXT Administrator"
```

For the default Compose stack, set `AUTH_BOOTSTRAP_PASSWORD` in the private root `.env` and run `docker compose --profile admin-bootstrap run --rm admin-bootstrap admin@example.edu "CNTXT Administrator"`. The bootstrap CLI runs once, does not require an existing teacher, and does not expose a public setup route. Remove the temporary password afterward. Sign in with that password and open **Administración → Autenticación**.

Create a Google Cloud OAuth client of type **Web application**. Add the browser origin shown in the panel to **Authorized JavaScript origins** and its calculated redirect URI to **Authorized redirect URIs**. Local development uses frontend origin `http://localhost:5173` and callback `http://localhost:3000/api/auth/callback/google`; default Compose uses origin and callback host `http://localhost:8080`. Add the test account to the consent screen if the app is in Testing status.

In the panel, enter the canonical API URL, exact frontend origins, one or more exact email domains, the Google Client ID, and Client Secret. The secret field is write-only; leaving it blank preserves the stored secret, and the remove action clears Google configuration. Save to activate the settings for new requests. A Google login already in progress may need to be restarted after credentials change. Google `hd` is only a provider hint; CNTXT independently requires a verified email and exact domain match.

Keep `BETTER_AUTH_SECRET` and `AUTH_SETTINGS_ENCRYPTION_KEY` server-side. Generate the encryption key with `openssl rand -hex 32`, back it up securely, and preserve it across restarts; losing it makes the stored Google secret unreadable. Never put any of these secrets in `apps/web/.env`, a `VITE_*` variable, or a frontend build argument. Never share the Google Client Secret in an issue or chat.

Academic administrators use the admin workspace to upload CSVs, inspect grouped validation issues, reconciliation counts, warnings, and local-correction differences, then explicitly apply the accepted rows. Student and teacher identity is their identification number; the first valid occurrence supplies their personal fields, while later occurrences still contribute course, group, and enrollment data. Courses are keyed by `CodigoInterno`; synonyms are retained independently by program and department. A group is keyed by internal course code plus group number. If multiple valid teacher IDs are reported for that group, it remains unassigned and its enrollments are retained. Each enrollment belongs to its own period, so a file may contain multiple periods and a missing period rejects only that row. CSV staging excludes personal email, phone, cellphone, and residential address. Importing does not cancel enrollments absent from the file or deactivate omitted groups. Explicit `cancelada` records deactivate only their matching enrollment, and local overrides remain effective while incoming source differences are reported. Staged data does not modify academic records until confirmation; rows with errors are excluded while accepted rows can still be applied. To bootstrap or revoke the admin allowlist, use verified Better Auth user IDs with the runtime `DATABASE_URL`:

```bash
DATABASE_URL="$DATABASE_URL" npm run admin:access -w @cntxt/api -- grant <target-user-id> <operator-user-id>
DATABASE_URL="$DATABASE_URL" npm run admin:access -w @cntxt/api -- revoke <target-user-id> <operator-user-id>
```

For first installation, see [DEPLOYMENT.md](DEPLOYMENT.md) for Docker Compose with local PostgreSQL or the external-PostgreSQL Compose variant. The one-shot migration service gates API startup. PostgreSQL is not published on the host by default, and the named volume persists across normal restarts and updates.

For password-only local use, Google credentials are not required. To test real Google OAuth, configure the Client ID and Secret in the admin panel and register the redirect URI shown there in Google Cloud Console.

## Data and security

- Institutional CSV data is staged and applied to PostgreSQL through an audited admin workflow.
- Database changes are managed through versioned SQL migrations.
- Omitted CSV rows are not interpreted as cancellations. Only explicit
  `cancelada` enrollment rows deactivate enrollments; omitted groups remain active.
- Node API routes use Better Auth's HttpOnly session cookie. A verified identity must be explicitly linked to a teacher ID; matching institutional email does not grant group access.
- Project updates use transactions and version checks to detect
  concurrent modifications.

## API

- `GET /health`
- Better Auth endpoints under `/api/auth/*`, including Google OAuth sign-in/callback and session sign-out.
- `GET /api/contexto`
- `GET /api/catalogos`
- `GET /api/curriculos/:codigoCurso`
- `GET /api/grupos/:idGrupo/estudiantes`
- `GET /api/grupos/:idGrupo/proyecto`
- `PUT` or `POST /api/grupos/:idGrupo/proyecto`
- `GET /api/cursos/integracion?q=...`
- `/api/admin/*` — allowlist-protected CSV imports, record overrides, identity links, and audit history.

## Further documentation

See [`docs/architecture/overview.md`](docs/architecture/overview.md) and [`docs/architecture/module-boundaries.md`](docs/architecture/module-boundaries.md) for the architecture; [`DEPLOYMENT.md`](DEPLOYMENT.md) and [`docs/operations/backup-restore.md`](docs/operations/backup-restore.md) for deployment and database operations; and [`TESTING.md`](TESTING.md) for validation procedures. The frontend uses same-origin API paths by default. Historical data provisioning remains operator-managed; legacy administrative exports are retired.
