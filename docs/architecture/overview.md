# Architecture Overview

CNTXT is a TypeScript modular monolith: one React/Vite web application, one
Express/Node API, one PostgreSQL database, and npm workspaces for the API,
backend, and browser-safe shared contracts. Better Auth provides
authentication and database-backed sessions; CNTXT application services own
authorization. Docker Compose supports an owned PostgreSQL 19 service and an
external PostgreSQL 19 connection.

```text
React feature ──► shared contracts / API client ──► Express + Better Auth
                                                       │
                                                       ▼
                                               application use case
                                                │             │
                                                ▼             ▼
                                              domain     application ports
                                                             ▲
                                                             │
                                                   infrastructure adapters
                                                             │
                                                             ▼
                                                        PostgreSQL
```

## Runtime composition

`apps/api/src/server.ts` is the runtime composition root. It creates the
PostgreSQL pool, verifies the server is PostgreSQL 19, constructs Better Auth,
instantiates infrastructure adapters and application services, and injects
those services into `createApp`. The app configures Express middleware and
registers dedicated routers. HTTP controllers do not construct repositories
or access SQL.

## Backend modules

- `packages/backend/src/domain/` owns project validation and draft privacy,
  academic-import planning, access-control policies, academic-administration
  rules, team/submission/evaluation rules, and server/OAuth/branding policies.
- `packages/backend/src/application/` owns project, access-control,
  academic-data, academic-administration, academic-import, team/evaluation,
  server-administration, OAuth-settings, and branding use cases. Persistence,
  authorization, storage, and health-check dependencies are expressed as
  application-owned ports.
- `packages/backend/src/infrastructure/postgres/` owns SQL, PostgreSQL
  transactions, advisory locks, bulk operations, and repository adapters.
  Academic catalogs, groups, curricula, integration courses, imports, access
  control, projects, team/evaluation, administration, and health checks use
  focused adapters rather than a generic repository.
- `apps/api/src/infrastructure/` owns API-specific adapters such as Better
  Auth settings persistence, CSV reading, filesystem branding storage, and
  server diagnostics/temporary-file cleanup.
- `apps/api/src/http/routes/` owns direct Express route handlers for projects,
  access control, academic administration/data/imports, teams/evaluations,
  OAuth settings, server administration, and branding. `apps/api/src/app.ts`
  owns middleware, authentication integration, route registration, and
  centralized error handling.

## Frontend features

`apps/web/src/App.tsx` owns authentication bootstrap, navigation, application
layout, and feature selection. Feature modules own their workflow state,
presentation, and API orchestration:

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

Academic import preview and staging are non-mutating. Applying an import
requires explicit confirmation and uses transactional persistence. Omitted
enrollments are not implicitly cancelled. Project writes preserve consent,
authorization, version checks, transactions, advisory locks, and bulk writes.
Team and evaluation writes preserve membership, enrollment, publication, and
concurrency rules.

## Architecture enforcement and validation

ESLint and backend architecture tests enforce dependency direction, keep SQL
and PostgreSQL out of domain/application and HTTP controllers, prevent web
imports of backend code, and guard against reintroducing the Fetch router,
bridge, broad `CntxtRepository`, and retired mixed modules.

`npm run test:all` runs typechecks, lint, formatting, unit tests, and production
builds. It does not itself provision PostgreSQL or run browser acceptance.
The isolated PostgreSQL 19, import, authentication, deployment, and browser
procedures are documented in [TESTING.md](../../TESTING.md).
