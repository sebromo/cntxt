# Development

## Prerequisites

- Node.js 26 LTS and npm 10 or later.
- PostgreSQL for local API development.
- Docker Compose v2 for container and isolated database workflows.

Run `npm ci` from the repository root. Set the single `DATABASE_URL` to a
development database owned by the configured account. The same URL is used by
the migration commands and API. Keep `.env` local and never use an institutional
or production database for tests.

Apply database changes explicitly before starting development servers:

```bash
npm run db:migrate -w @cntxt/api
npm run db:migrate-auth -w @cntxt/api
npm run dev
```

Vite serves the frontend on port 5173 and proxies API/auth traffic to the
Express server on port 3000. The web client uses same-origin API paths by
default; `VITE_API_BASE_URL` is only an optional development override.

## Workspace responsibilities

- `apps/web`: React, Vite, presentation, and browser API client.
- `apps/api`: Express, Better Auth, configuration, upload handling, and
  application process lifecycle.
- `packages/backend`: backend routing/workflows, PostgreSQL access, and
  migrations (separation into smaller domain/application/infrastructure
  modules is ongoing).
- `packages/shared`: common types and runtime validation.

Run `npm run test:all` for the currently configured typecheck, unit-test, and
production-build checks. PostgreSQL integration tests are opt-in; follow
[TESTING.md](../../TESTING.md) to configure an isolated test database. The
protected CSV acceptance procedure is separate and preview-only.
