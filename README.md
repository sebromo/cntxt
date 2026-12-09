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

Clone the repository you have access to and run the guided installer:

```bash
git clone <repository-url> CNTXT
cd CNTXT
./install.sh
```

The installer checks Docker, requests the canonical public URL and initial
administrator details, generates database credentials, protects `.env`, applies
migrations, creates the administrator through the one-time secure bootstrap,
and waits for service health checks. It never removes volumes or overwrites
existing configuration. If initialization is interrupted after `.env` is
created, rerun `./install.sh install`; it preserves the original settings and
credentials, verifies database state, resumes migrations, and only bootstraps
an administrator if one does not already exist. Open the reviewed application
URL to sign in.

For development from source, continue to use `.env.example` as described below.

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
npm run db:migrate-auth -w @cntxt/api
npm run db:migrate -w @cntxt/api
npm run dev
```

Open <http://localhost:5173>. Vite proxies API and authentication requests to
Express on port 3000. Run `npm run test:all` for the standard typecheck, lint,
format, unit-test, and production-build validation. It does not create a
database or run browser acceptance. PostgreSQL integration and Playwright
procedures require isolated test environments; see [TESTING.md](TESTING.md).

## Configure Google OAuth

The installer seeds database-backed authentication settings from the canonical
`PUBLIC_URL`. After initialization, settings saved through **Servidor** take
precedence over environment values; changing the environment does not overwrite
those settings. Optional services and server preferences are configured
through **Servidor**; the Google Client Secret is encrypted using an
AES-256-GCM key derived from the stable Better Auth secret with HKDF-SHA-256
and a CNTXT-specific context, and is never returned to the browser.

The initial administrator is created by the installer using the one-time
operator-controlled bootstrap. To resume an interrupted first installation,
use `./install.sh install`; it refuses to overwrite `.env` and does not rerun
bootstrap if an administrator already exists. The temporary password is not
written to `.env`.

Manage additional administrator identities and privileges with
`./install.sh admins`. Change the canonical URL with `./install.sh configure`;
the operation preserves the allowed email-domain policy and existing OAuth
credentials. Application updates and daily operations are available through
`./install.sh` or its explicit `update`, `start`, `stop`, `restart`, `status`,
and `logs` commands.

Create a Google Cloud OAuth client of type **Web application**. Add the browser origin shown under **Servidor → HTTP** to **Authorized JavaScript origins** and the calculated redirect URI shown under **Servidor → Autenticación** to **Authorized redirect URIs**. Local development uses frontend origin `http://localhost:5173` and callback `http://localhost:3000/api/auth/callback/google`; default Compose starts at `http://localhost:8080`. Add the test account to the consent screen if the app is in Testing status.

In **Servidor → Autenticación**, enter one or more exact email domains, the Google Client ID, and Client Secret. **Servidor → HTTP** controls the canonical URL and exact frontend origins. The secret field is write-only; leaving it blank preserves the stored secret, and removing Google clears its saved credentials. Google cannot be enabled without both provider credentials and an allowed domain. A Google login already in progress may need to be restarted after credentials change. Google `hd` is only a provider hint; CNTXT independently requires a verified email and exact domain match.

Docker generates the Better Auth secret once and stores it in the persistent `cntxt-auth-secret` volume, outside PostgreSQL. Back up and restore that volume together with the database; losing it invalidates sessions and prevents decryption of saved Google credentials. Existing installations can retain their current `BETTER_AUTH_SECRET` in their private `.env` for the first startup after upgrading, which seeds the persistent volume. Once the volume contains a secret, that value is authoritative; changing or removing the environment variable does not rotate it. Secret rotation is not automated; plan for its session and saved OAuth credential effects before replacing the persisted value. Existing installations with legacy encrypted Google credentials can temporarily set `LEGACY_AUTH_SETTINGS_ENCRYPTION_KEY` to their previous 32-byte hex key; saving the OAuth settings again re-encrypts the credential with the derived key. Never put secrets in `apps/web/.env`, a `VITE_*` variable, or a frontend build argument. Never share the Google Client Secret in an issue or chat.

Academic administrators use the admin workspace to upload CSVs, inspect grouped validation issues, import counts, warnings, and local-correction or account-data discrepancies, then explicitly apply accepted rows. Teacher and student source records remain keyed by their academic identifiers; accounts are matched only by exact normalized institutional email. Better Auth account names and emails remain authoritative, and imports never change account data or CNTXT roles. Courses are keyed by `CodigoInterno`; synonyms are retained independently by program and department. A group is keyed by internal course code plus group number. If multiple valid teacher IDs are reported for that group, it remains unassigned and its enrollments are retained. Each enrollment belongs to its own period, so a file may contain multiple periods and a missing period rejects only that row. CSV staging excludes personal email, phone, cellphone, and residential address; institutional emails are retained as academic source data for exact matching and discrepancy review. Importing does not cancel enrollments absent from the file or deactivate omitted groups. Explicit `cancelada` records deactivate only their matching enrollment, and local overrides remain effective while incoming source differences are reported. Staged data does not modify academic records until confirmation; rows with errors are excluded while accepted rows can still be applied. Use `./install.sh admins` for administrator account changes; it uses the application's authorization service and protects the last active administrator.

For fresh or existing installations, upgrades, administrator management, and
routine operations, see [Deployment](docs/operations/deployment.md). The
one-shot migration service gates API startup. PostgreSQL is not published on
the host by default, and the named volume persists across normal restarts and
updates.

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
