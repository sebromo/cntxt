# Architecture Overview

CNTXT is a TypeScript modular monolith: one React/Vite web application, one
Express/Node API, one PostgreSQL database, and npm workspaces for the API,
backend, and browser-safe shared contracts. Better Auth provides sessions.
Docker Compose supports both an owned PostgreSQL 19 service and an external
PostgreSQL 19 connection. No queue, cache, ORM, or distributed services are
required.

```text
React feature ──► shared API contracts ──► Express HTTP/auth
                                             │
                                             ▼
                                      application use case
                                       │             │
                                       ▼             ▼
                                     domain     application ports
                                                     ▲
                                                     │
                                         PostgreSQL infrastructure
                                                     │
                                                     ▼
                                                 PostgreSQL
```

The API composition root in `apps/api/src/server.ts` creates the PostgreSQL
pool, Better Auth runtime, PostgreSQL project adapter, and project application
service. Express owns public HTTP, authentication integration, request
handling, and HTTP error mapping. The web client consumes DTOs and API methods
from its shared-contract imports; it does not import server implementations.

## Current implementation

- `packages/backend/src/domain/projects/` contains pure project payload
  parsing, registration validation, and draft privacy normalization. The
  policies use catalog and enrollment facts supplied by the persistence
  operation; they perform no I/O.
- `packages/backend/src/application/` contains the project service, explicit
  project and academic-administration services, their repository/access
  ports, and application errors. The services check actor permissions, apply
  domain policies, and coordinate reads and writes without HTTP or SQL.
- `packages/backend/src/infrastructure/postgres/repositories/` contains the
  PostgreSQL implementation boundary. `PostgresProjectRepository` owns
  project/draft SQL, transactions, locks, academic validation, and version
  handling; `PostgresAcademicAdminRepository` owns academic-record,
  override, audit, and teacher-identity-link persistence. `CntxtRepository`
  remains responsible for academic catalog, curriculum, group, and student
  operations.
- The project/draft endpoints are Express routes in
  `apps/api/src/http/routes/projects.ts`. They authenticate through the
  existing Better Auth integration, invoke the application service, and map
  application/domain outcomes to the existing HTTP response contract.
- Academic record listing/creation, local overrides, audit history, and
  teacher identity-link operations are Express routes in
  `apps/api/src/http/routes/academic-admin.ts`. Domain policy and the
  application service preserve existing permissions, pagination, attribution,
  and response contracts.
- `apps/web/src/features/projects/useProjectWorkflow.ts` owns project context,
  group selection, loading, saving, draft state, and related API orchestration.
  The editor presentation and much of the application shell remain in
  `App.tsx`.
- `packages/shared` owns serializable DTOs and shared identity/email helpers.
  It no longer owns project business validation or draft privacy
  normalization.

## Remaining legacy structure

Most routes outside project management and academic-record administration
still pass through the adapter in
`apps/api/src/app.ts` into the Fetch router in `packages/backend/src/index.ts`.
The backend router continues to coordinate HTTP-shaped workflows for site
access/role management, academic imports, evaluations, and results. These
endpoints are not yet direct Express controllers. The academic-administration
slice does not include CSV imports or site role management.

The broad `CntxtRepository` still handles academic catalog, curriculum,
group, and student persistence. Access control, academic imports,
teams/evaluations, and their persistence remain subsequent work.
`access-control.ts`, `team-evaluation.ts`, and `academic-loads/` still mix
business decisions and persistence to varying degrees.

The repository root ESLint configuration now checks import restrictions for
shared, domain, application, infrastructure, HTTP controllers, and web code.
These rules guard important dependency directions; the remaining legacy
backend router and older services still need progressive migration.

PostgreSQL remains the source of truth. Existing SQL migrations, staged
academic-import pipeline, explicit cancellation semantics, audit behavior,
project and draft version checks, privacy transformations, and team/evaluation
transactions remain unchanged. The one-shot Compose migrator and existing
deployment topology are not altered by this architecture slice.

For implemented boundaries and the migration roadmap, see
[module boundaries](module-boundaries.md) and the
[architecture review](architecture-review.md).
