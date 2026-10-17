# CNTXT

CNTXT is an academic project-management platform for the
Institución Universitaria Pascual Bravo. It supports the
management of classroom projects, participating courses,
student teams, and their associated learning outcomes.

## Architecture

CNTXT is built as a TypeScript monorepo:

- **Web:** React, TypeScript, and Vite.
- **API:** Node.js 22 LTS and Express with TypeScript, backed by the platform-neutral `packages/backend`. The Cloudflare Worker remains an optional compatibility adapter during transition.
- **Database:** PostgreSQL with distinct runtime and migration URLs. The API uses `DATABASE_URL`; schema commands use `MIGRATION_DATABASE_URL`.
- **Authentication:** Better Auth supports institutional email/password, Google OAuth, or both on one account. The retained Worker still accepts Google ID tokens during transition.
- **Institutional data:** PostgreSQL is the operational source. Administrators stage and confirm institutional CSV imports; the protected legacy Sheets reader remains available only for explicit migration work.
- **Shared package:** Common contracts and validation rules.

The migrator owns PostgreSQL schema changes; the API runtime role has DML-only access. PostgreSQL stores application data in the `cntxt` schema.
Institutional Sheets provide source data for catalogs,
curricula, groups, and enrollments.

## Repository structure

- `apps/web` — Web application.
- `apps/api` — Express process, configuration, logging, and migration commands.
- `apps/worker` — optional Cloudflare adapter for the shared backend; it has no scheduled Sheets job.
- `packages/backend` — HTTP handler, PostgreSQL repository/migrations, Google Sheets integration, and backend tests used directly by Node.
- `packages/shared` — Shared contracts and validation.

## Development

Requirements: Node.js 22 LTS and npm 10+. A PostgreSQL server is needed for database-backed local operation; Docker Compose can provide an isolated local database.

```bash
npm ci
npm run typecheck
npm test
npm run build
```

Copy `.env.example` to `.env` and `apps/web/.env.example` to `apps/web/.env`. Set `DATABASE_URL` to the CNTXT runtime role and `MIGRATION_DATABASE_URL` to the distinct migrator role for the same database; set `AUTH_MODE=password`. The login uses the teacher's institutional email as the Better Auth account email, matching `teachers.teacher_email_institutional`. An administrator can provision a password for an active teacher with:

```bash
NODE_ENV=development npm run auth:provision -w @cntxt/api -- docente@pascualbravo.edu.co 'Teacher Name'
```

Set `AUTH_PROVISION_PASSWORD` temporarily in the untracked root `.env` before running the command, then remove it.

To offer both options, configure `AUTH_MODE=both` in the API and `VITE_AUTH_MODE=both` in the web app, plus the server-side Google OAuth client ID and secret. Public password sign-up is disabled; account provisioning checks the active teacher email and never creates a second identity if the same email already exists.

Then run the Express API and Vite frontend with:

```bash
npm run dev
```

The frontend proxies `/api` to Express in development and uses same-origin API calls in production unless `VITE_API_BASE_URL` is set. Never commit credentials or expose secrets through `VITE_*` variables.

Academic administrators use the admin workspace to upload CSVs, inspect validation errors and local-correction differences, refresh previews, and explicitly apply imports. Staged data does not modify academic records until confirmation. To bootstrap or revoke the admin allowlist, use verified Better Auth user IDs with `MIGRATION_DATABASE_URL`:

```bash
MIGRATION_DATABASE_URL="$MIGRATION_DATABASE_URL" npm run admin:access -w @cntxt/api -- grant <target-user-id> <operator-user-id>
MIGRATION_DATABASE_URL="$MIGRATION_DATABASE_URL" npm run admin:access -w @cntxt/api -- revoke <target-user-id> <operator-user-id>
```

For first installation, see [DEPLOYMENT.md](DEPLOYMENT.md) for Docker Compose with local PostgreSQL or the external-PostgreSQL Compose variant. Compose applies migrations before starting the API. PostgreSQL is not published on the host by default, and the named volume persists across normal restarts and updates.

For password-only local use, Google credentials are not required. To test real Google OAuth, set both auth mode variables to `both`, configure the server-side `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, and register `http://localhost:3000/api/auth/callback/google` as an authorized redirect URI.

## Data and security

- Institutional CSV data is staged and applied to PostgreSQL through an audited admin workflow. Scheduled Sheets synchronization is retired.
- Database changes are managed through versioned SQL migrations.
- Records absent from the source are deactivated rather than
  deleted, preserving historical references.
- Node API routes use Better Auth's HttpOnly session cookie. A verified identity must be explicitly linked to a teacher ID; matching institutional email does not grant group access.
- The Worker retains Google ID-token validation as an optional adapter, but has no Sheets cron.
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

See [`DEPLOYMENT.md`](DEPLOYMENT.md) for environment configuration, database migrations, synchronization, and deployment procedures.
The production frontend should use same-origin API paths or configure `VITE_API_BASE_URL` explicitly.
See [`MIGRATION_STATUS.md`](MIGRATION_STATUS.md) and [`MIGRATION_MATRIX.md`](MIGRATION_MATRIX.md) for the audited migration state, feature parity, risks, and acceptance plan. Historical data provisioning is outside this branch and will be handled separately; the legacy administrative exports are retired, while isolated database validation and verified deployment/backup recovery remain open.
