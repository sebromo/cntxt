# CNTXT

CNTXT is an academic project-management platform for the
Institución Universitaria Pascual Bravo. It supports the
management of classroom projects, participating courses,
student teams, and their associated learning outcomes.

## Architecture

CNTXT is a TypeScript modular monolith in npm workspaces: one React/Vite web
application, one Node.js 26 API process using Express 5, and one PostgreSQL 19
database. The API uses `pg` for direct PostgreSQL access. Docker Compose
supports a self-contained database or an externally managed PostgreSQL
instance.

- **Authentication:** Better Auth owns authentication and database-backed
  sessions, supporting institutional password sign-in and optional Google
  OAuth. CNTXT application services and policies enforce authorization.
- **Institutional data:** PostgreSQL is the operational source. Administrators
  preview and explicitly apply institutional CSV imports.

The default Compose deployment uses the `cntxt` database and account, which
owns the application schema. The API and one-shot migration service use the
same `DATABASE_URL`; application data is stored in the `cntxt` schema.

## Repository structure

```text
apps/
  web/                 React/Vite application shell, features, and browser API client
  api/                 Express app/routes, Better Auth, API adapters, tests,
                       composition root, and server startup
packages/
  backend/             Domain policies/models, application services and ports,
                       PostgreSQL adapters, migrations, and backend tests
  shared/              Browser-safe shared types, contracts, and validation
docs/architecture/     Architecture overview, module boundaries, and decision records
```

In particular, HTTP route registration belongs to `apps/api/src/http/routes/`;
`packages/backend` does not own the HTTP server or Express routes.
[`docs/architecture/overview.md`](docs/architecture/overview.md) introduces
the architecture, and
[`docs/architecture/module-boundaries.md`](docs/architecture/module-boundaries.md)
describes dependency rules.

## Quick Start: Clone and Run

### Requirements

- Git.
- Docker Engine, Docker Compose v2, and the Docker Buildx/BuildKit plugin for
  the all-in-one setup.
- Node.js 26 LTS and npm 10+ for development from source.

Clone the repository you have access to, then start the local stack:

```bash
git clone <repository-url> CNTXT
cd CNTXT
cp .env.example .env
```

In `.env`, set a strong `POSTGRES_PASSWORD` and the same URL-encoded password in `DATABASE_URL`. Keep `.env` private. The installation starts with password authentication at `http://localhost:8080`; configure the final public URL and optional authentication providers later in **Servidor**.

Build and start the application:

```bash
docker compose up --build -d
docker compose ps --all
docker compose logs --tail=50 db api
curl --fail http://localhost:3000/health
```

Open <http://localhost:8080>. PostgreSQL initializes database `cntxt` owned by account `cntxt`, using UTF-8. The one-shot `migrate` service applies application and Better Auth schema migrations from version-controlled files before the API starts; both migration stages and the API use `DATABASE_URL`. A failed migration prevents API startup. The named `cntxt-postgres` volume persists across restarts and upgrades; `docker compose down` does not remove it. Never use `docker compose down -v` unless you intend to delete the local database.

This starts an empty database schema; it does not load institutional records or create an administrator. Academic use requires approved CNTXT data, an active teacher identity, and an explicitly authorized administrator. Coordinate initial data and account provisioning with the CNTXT database operator before treating a fresh installation as ready for users.

The Compose ports bind to the local machine. For remote access, point the Cloudflare Tunnel public hostname at `http://localhost:8080`; do not expose the VM ports publicly. To use an externally managed PostgreSQL database, follow the `docker-compose.external.yml` instructions in [Deployment](docs/operations/deployment.md).

### Development from Source

Use Node.js 26/npm 10 and a reachable PostgreSQL database. Both application migrations and the API use the same `DATABASE_URL`. Then:

```bash
git clone <repository-url> CNTXT
cd CNTXT
cp .env.example .env
cp apps/web/.env.example apps/web/.env
npm ci
```

For source development, set `DATABASE_URL` to a reachable PostgreSQL 19 database. The example uses Docker's `db` hostname; when running Node directly on the host, change it to `localhost` (or the address of the database). Development uses a local-only authentication secret unless `BETTER_AUTH_SECRET` is supplied. The web app discovers enabled login methods from the API at runtime; `VITE_AUTH_MODE` is no longer used. Apply the schemas explicitly using the same URL, then run both development servers:

```bash
npm run db:migrate -w @cntxt/api
npm run db:migrate-auth -w @cntxt/api
npm run dev
```

Open <http://localhost:5173>. Vite proxies API and authentication requests to
Express on port 3000. Run `npm run test:all` for the standard typecheck, lint,
format, unit-test, and production-build validation. It does not create a
database or run browser acceptance. PostgreSQL integration and Playwright
procedures require isolated test environments; see [TESTING.md](TESTING.md).

## Configure Google OAuth

The first API startup creates database-backed settings using the local Compose URL and an empty Google domain policy. Optional services and server preferences are configured afterward through **Servidor**; updates activate without an API restart or frontend rebuild. The Google Client Secret is encrypted using an AES-256-GCM key derived from the stable Better Auth secret with HKDF-SHA-256 and a CNTXT-specific context; it is never returned to the browser.

For an empty installation, set `AUTH_BOOTSTRAP_PASSWORD` to a strong temporary password in the private `.env`, then create the first administrator using the account they intend to administer:

```bash
npm run admin:bootstrap -w @cntxt/api -- admin@institution.edu "CNTXT Administrator"
```

For the default Compose stack, set `AUTH_BOOTSTRAP_PASSWORD` in the private root `.env` and run `docker compose --profile admin-bootstrap run --rm admin-bootstrap admin@institution.edu "CNTXT Administrator"`. The one-time CLI derives the initial exact allowed email domain from this verified bootstrap identity; no domain placeholder is needed. It does not require an existing teacher and does not expose a public setup route. Remove the temporary password afterward. Sign in locally, then configure the public URL and optional services in **Servidor**.

Create a Google Cloud OAuth client of type **Web application**. Add the browser origin shown under **Servidor → HTTP** to **Authorized JavaScript origins** and the calculated redirect URI shown under **Servidor → Autenticación** to **Authorized redirect URIs**. Local development uses frontend origin `http://localhost:5173` and callback `http://localhost:3000/api/auth/callback/google`; default Compose starts at `http://localhost:8080`. Add the test account to the consent screen if the app is in Testing status.

In **Servidor → Autenticación**, enter one or more exact email domains, the Google Client ID, and Client Secret. **Servidor → HTTP** controls the canonical URL and exact frontend origins. The secret field is write-only; leaving it blank preserves the stored secret, and removing Google clears its saved credentials. Google cannot be enabled without both provider credentials and an allowed domain. A Google login already in progress may need to be restarted after credentials change. Google `hd` is only a provider hint; CNTXT independently requires a verified email and exact domain match.

Docker generates the Better Auth secret once and stores it in the persistent `cntxt-auth-secret` volume, outside PostgreSQL. Back up and restore that volume together with the database; losing it invalidates sessions and prevents decryption of saved Google credentials. Existing installations can retain their current `BETTER_AUTH_SECRET` in their private `.env` for the first startup after upgrading, which seeds the persistent volume. Once the volume contains a secret, that value is authoritative; changing or removing the environment variable does not rotate it. Secret rotation is not automated; plan for its session and saved OAuth credential effects before replacing the persisted value. Existing installations with legacy encrypted Google credentials can temporarily set `LEGACY_AUTH_SETTINGS_ENCRYPTION_KEY` to their previous 32-byte hex key; saving the OAuth settings again re-encrypts the credential with the derived key. Never put secrets in `apps/web/.env`, a `VITE_*` variable, or a frontend build argument. Never share the Google Client Secret in an issue or chat.

Academic administrators use the admin workspace to upload CSVs, inspect grouped validation issues, reconciliation counts, warnings, and local-correction differences, then explicitly apply the accepted rows. Student and teacher identity is their identification number; the first valid occurrence supplies their personal fields, while later occurrences still contribute course, group, and enrollment data. Courses are keyed by `CodigoInterno`; synonyms are retained independently by program and department. A group is keyed by internal course code plus group number. If multiple valid teacher IDs are reported for that group, it remains unassigned and its enrollments are retained. Each enrollment belongs to its own period, so a file may contain multiple periods and a missing period rejects only that row. CSV staging excludes personal email, phone, cellphone, and residential address. Importing does not cancel enrollments absent from the file or deactivate omitted groups. Explicit `cancelada` records deactivate only their matching enrollment, and local overrides remain effective while incoming source differences are reported. Staged data does not modify academic records until confirmation; rows with errors are excluded while accepted rows can still be applied. To bootstrap or revoke the admin allowlist, use verified Better Auth user IDs with the runtime `DATABASE_URL`:

```bash
DATABASE_URL="$DATABASE_URL" npm run admin:access -w @cntxt/api -- grant <target-user-id> <operator-user-id>
DATABASE_URL="$DATABASE_URL" npm run admin:access -w @cntxt/api -- revoke <target-user-id> <operator-user-id>
```

For first installation, see [Deployment](docs/operations/deployment.md) for Docker Compose with local PostgreSQL or the external-PostgreSQL Compose variant. The one-shot migration service gates API startup. PostgreSQL is not published on the host by default, and the named volume persists across normal restarts and updates.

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
- Better Auth endpoints under `/api/auth/*`, including Google OAuth
  sign-in/callback and session sign-out.
- Academic context, catalogs, curricula, groups, projects and integration
  courses.
- Administration routes for academic imports and records, access control,
  server settings, OAuth settings, and branding.
- Team, submission, evaluation, results, and guest-access workflows.

## Further documentation

See [`docs/architecture/overview.md`](docs/architecture/overview.md) and [`docs/architecture/module-boundaries.md`](docs/architecture/module-boundaries.md) for the architecture; [`docs/operations/deployment.md`](docs/operations/deployment.md) and [`docs/operations/backup-restore.md`](docs/operations/backup-restore.md) for deployment and database operations; and [`TESTING.md`](TESTING.md) for validation procedures. See [`docs/security/authentication.md`](docs/security/authentication.md) and [`docs/domain/business-rules.md`](docs/domain/business-rules.md) for authentication and domain rules. The frontend uses same-origin API paths by default. Historical data provisioning remains operator-managed; legacy administrative exports are retired.
