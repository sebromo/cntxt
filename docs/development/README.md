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

- `apps/web`: React/Vite application shell, feature workflows, presentation,
  and browser API client.
- `apps/api`: Express application and HTTP routes, Better Auth integration,
  API-specific adapters, startup, and production composition root.
- `packages/backend`: domain policies, application services and ports,
  PostgreSQL infrastructure adapters, database migrations, and backend tests.
- `packages/shared`: browser-safe shared types, contracts, and validation.

Run `npm run test:all` for typechecking, lint, formatting, unit tests, and
production API/web builds. It does not create a database or run browser
acceptance. PostgreSQL integration tests and Playwright acceptance require
separate isolated environments; follow [TESTING.md](../../TESTING.md). The
local `npm run test:e2e` runner creates fresh PostgreSQL 19 test databases,
uses synthetic fixtures, and removes its temporary database container and
storage automatically.
