# Architecture Overview

CNTXT is a TypeScript modular monolith: one React/Vite web application, one
Node.js 26 API process using Express 5, one PostgreSQL 19 database, and npm
workspaces. The API and backend use `pg` for direct PostgreSQL access. Docker
Compose supports either its PostgreSQL service or an external PostgreSQL
connection. Better Auth owns authentication and database-backed sessions;
CNTXT application services and policies own authorization.

```text
                    React / Vite
                         |
                         v
                  Frontend features
                         |
                         v
                Shared contracts / API
                         |
                         v
                   Express 5 API
                         |
                         v
                Application services
                         |
                +--------+--------+
                |                 |
                v                 v
              Domain         Application ports
                                  ^
                                  |
                         Infrastructure adapters
                                  |
                                  v
                             PostgreSQL 19
```

The web app, API, and database are parts of one deployable product, not
microservices.

## Runtime composition

`apps/api/src/server.ts` is the production composition root. It creates the
PostgreSQL pool, verifies the server is PostgreSQL 19, constructs the Better
Auth runtime, PostgreSQL and API-specific adapters, and application services,
then injects the required dependencies into `createApp`. `apps/api/src/app.ts`
configures Express middleware, authentication integration, trusted-actor
resolution, error conversion, and router registration. HTTP handlers invoke
services; they do not construct PostgreSQL repositories or issue SQL.
`server.ts` starts the API and performs graceful shutdown. API-specific tests
live under `apps/api/tests/`.

Better Auth authenticates users and manages sessions. The API resolves a
trusted actor from the verified session and passes identity information to
application services. Application policies/services enforce permissions and
resource access on the server; frontend visibility is never an authorization
boundary.

## Backend modules

- `packages/backend/src/domain/` owns project validation and draft privacy,
  academic-import normalization, planning, conflict transformations, and pure
  summary calculations, access-control policies, academic-administration
  rules, team/submission/evaluation rules, and server/OAuth/branding policies.
- `packages/backend/src/application/` owns project, access-control,
  academic-data, academic-administration, academic-import orchestration,
  team/evaluation, server-administration, OAuth-settings, and branding use
  cases. Import preparation consumes the record stream, enforces row limits
  and progress, invokes domain planning, interprets database conflict facts
  through domain policies, and coordinates preview, refresh, retrieval,
  deletion, and confirmed application. Persistence, authorization, storage,
  and health-check dependencies are expressed as application-owned ports.
- `packages/backend/src/env.ts` defines the backend environment contract.
- `packages/backend/src/db/` owns database utilities and versioned SQL
  migrations; backend tests live in `packages/backend/tests/`.
- `packages/backend/src/infrastructure/postgres/` owns SQL, PostgreSQL
  transactions, advisory locks, bulk operations, and repository adapters.
  Academic catalogs, groups, curricula, integration courses, imports, access
  control, projects, team/evaluation, administration, and health checks use
  focused adapters rather than a generic repository. The import adapter owns
  COPY staging, conflict discovery, database comparisons and fingerprints,
  row queries, and atomic preview/application transactions; it does not plan
  CSVs or sequence import use cases.
- `apps/api/src/infrastructure/` owns the CSV reader,
  filesystem-backed branding storage, OAuth settings persistence, and server
  diagnostics/temporary-upload cleanup. `apps/api/src/infrastructure/postgres/`
  contains the API-specific PostgreSQL OAuth settings adapter.
- `apps/api/src/http/routes/` owns direct Express route handlers for projects,
  access control, academic administration/data/imports, teams/evaluations,
  OAuth settings, server administration, and branding. `apps/api/src/app.ts`
  owns middleware, authentication integration, route registration, and
  centralized error handling.

## Frontend features

`apps/web/src/App.tsx` owns authentication bootstrap, navigation, application
layout, and feature selection. The actual feature modules under
`apps/web/src/features/` own their workflow state, presentation, and API
orchestration:

- `features/authentication`
- `features/academic-admin` and `features/academic-imports`
- `features/access-control` and `features/branding`
- `features/projects`
- `features/student-teams` and `features/student-submissions`
- `features/teacher-evaluations`, `features/results`, and `features/guest-access`
- `features/server-administration`

Frontend features use the browser API client and shared contracts only; they
must not import backend or PostgreSQL implementations.

## Persistence and data integrity

PostgreSQL remains the source of truth. Existing SQL migration history,
checksums, and migration safety are preserved. PostgreSQL 19 is checked at
runtime, including external connections; the old-volume guard prevents
initializing beside an incompatible cluster and no automatic major-version
migration is performed.

Academic import planning and summary interpretation are pure domain policies.
The application service orchestrates imports through typed ports; PostgreSQL
adapters own staging and transactional persistence. Preview does not mutate
canonical records, and applying it requires explicit confirmation and
transactional validation. Omitted enrollments are not implicitly cancelled.
Project, team, and evaluation writes preserve authorization and concurrency
rules.

## Architecture enforcement and validation

ESLint and backend architecture tests enforce dependency direction, keep SQL
and PostgreSQL out of domain/application and HTTP controllers, prevent web
imports of backend code, and guard against reintroducing the Fetch router,
bridge, broad `CntxtRepository`, and retired mixed modules.

`npm run test:all` runs typechecks, lint, formatting, unit tests, and production
API/web builds. It does not itself provision PostgreSQL or run browser
acceptance. The PostgreSQL 19 integration and Playwright acceptance procedure
uses fresh, isolated databases and automatic cleanup; see
[TESTING.md](../../TESTING.md).
