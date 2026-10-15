# CNTXT

CNTXT is an academic project-management platform for the
Institución Universitaria Pascual Bravo. It supports the
management of classroom projects, participating courses,
student teams, and their associated learning outcomes.

## Architecture

CNTXT is built as a TypeScript monorepo:

- **Web:** React, TypeScript, and Vite.
- **API:** Cloudflare Workers with TypeScript.
- **Database:** PostgreSQL, accessed through Cloudflare Hyperdrive.
- **Authentication:** Google identity, restricted to the
  institutional domain.
- **Institutional data:** Google Sheets, synchronized to PostgreSQL.
- **Shared package:** Common contracts and validation rules.

PostgreSQL stores application data in the `cntxt` schema.
Institutional Sheets provide source data for catalogs,
curricula, groups, and enrollments.

## Repository structure

- `apps/web` — Web application.
- `apps/worker` — API, authentication, database access,
  migrations, and institutional-data synchronization.
- `packages/shared` — Shared contracts and validation.
  
## Development

Requirements: Node.js 20+ and npm 10+.

\```bash
npm ci
npm run typecheck
npm test
npm run build
npm run deploy:dry-run -w @cntxt/worker
\```

Run the local development environment with:

\```bash
npm run dev
\```

Configure local Worker secrets in `.dev.vars`.
Never commit credentials or expose secrets through `VITE_*`
variables.

## Data and security

- Institutional data is synchronized from Google Sheets
  into PostgreSQL.
- Database changes are managed through versioned SQL migrations.
- Records absent from the source are deactivated rather than
  deleted, preserving historical references.
- API routes validate Google identity tokens and restrict access
  to authorized institutional users.
- Project updates use transactions and version checks to detect
  concurrent modifications.

## API

- `GET /health`
- `GET /api/auth/me`
- `GET /api/contexto`
- `GET /api/catalogos`
- `GET /api/curriculos/:codigoCurso`
- `GET /api/grupos/:idGrupo/estudiantes`
- `GET /api/grupos/:idGrupo/proyecto`
- `PUT` or `POST /api/grupos/:idGrupo/proyecto`
- `GET /api/cursos/integracion?q=...`

## Further documentation

See [`DEPLOYMENT.md`](DEPLOYMENT.md) for environment configuration,
database migrations, synchronization, and deployment procedures.
\```
 