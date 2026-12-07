# Module Boundaries

| Module                                         | Responsibility                                                                                                     | Must not depend on                                                         |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| `packages/shared`                              | Browser-safe transport contracts, shared types, and validation utilities                                           | Express, React implementation details, PostgreSQL, backend implementations |
| `packages/backend/src/domain`                  | Pure academic, project, import planning/conflict policies/summary calculations, evaluation, and settings rules     | Application, infrastructure, HTTP, React, PostgreSQL                       |
| `packages/backend/src/application`             | Use-case sequencing, authorization decisions, import orchestration, and application-owned ports                    | Concrete infrastructure, Express, React, PostgreSQL clients                |
| `packages/backend/src/infrastructure/postgres` | SQL, typed persistence operations, COPY staging, comparison facts, fingerprints, transactions, locks, and adapters | HTTP controllers, frontend                                                 |
| `apps/api/src/http/routes`                     | Express request parsing, trusted actor integration, service invocation, and HTTP response/error mapping            | SQL, PostgreSQL clients, concrete repositories                             |
| `apps/api/src/infrastructure`                  | CSV reading, filesystem branding, OAuth settings persistence, runtime diagnostics, and temporary-file cleanup      | Frontend                                                                   |
| `apps/api/src/server.ts`                       | Production composition root: creates pools, adapters, services, and injects them                                   | Feature business logic in route handlers                                   |
| `apps/api/src/app.ts`                          | Express middleware, Better Auth integration, trusted actor resolution, route registration, error conversion        | Repository construction, SQL                                               |
| `apps/web/src/features/*`                      | Frontend workflow state, feature UI, and API orchestration                                                         | Backend implementations, PostgreSQL                                        |
| `apps/web/src/App.tsx`                         | Authentication bootstrap, navigation, layout, and feature composition                                              | Backend implementations, PostgreSQL                                        |

## Dependency direction

```text
React / Vite
     │
     v
Frontend features ──► shared contracts / browser API client
                                  │
                                  v
                          Express 5 API
                                  │
                                  v
                       application services ──► domain
                                  ▲
                                  │
                         application-owned ports
                                  ▲
                                  │
                 infrastructure adapters ──► PostgreSQL 19
```

`apps/api/src/server.ts` is the production composition root: it constructs
PostgreSQL infrastructure adapters and application services, then injects them
through the required `AppDependencies` contract. `apps/api/src/app.ts`
configures Express and registers the production routers. Route handlers do not
construct PostgreSQL repositories or issue SQL. Application services depend
on application-owned ports; domain and application modules do not depend on
infrastructure.

Better Auth owns authentication and session management. HTTP resolves a
trusted actor from the verified session and passes identity information to
application services. Application services and policies enforce authorization
for sensitive operations on the server; frontend visibility is not an
authorization boundary.

## Automated boundary checks

ESLint and `packages/backend/tests/architecture.test.ts` enforce or check:

- Shared, domain, application, infrastructure, HTTP, and frontend import
  restrictions.
- No SQL or PostgreSQL dependencies in domain/application modules.
- No PostgreSQL access, SQL, or repository imports in Express route modules.
- No backend implementation imports from the web application.
- Cross-feature imports use the owning feature's `index.ts` public entry point.
- Infrastructure adapters cannot directly import another feature's adapters.
- No `fetchApi`, Express-to-Fetch bridge, `CntxtRepository`, or removed
  mixed-responsibility modules.
- PostgreSQL adapter construction is limited to `apps/api/src/server.ts`.

The architecture tests inspect source imports and responsibilities; directory
names alone are not treated as proof of compliance.

## Persistence ownership

Persistence is divided among focused adapters, including academic
administration, catalogs, groups/students/enrollments, curricula, integration
courses, imports, access control, projects/drafts, team/evaluation, server
settings, and database health. The academic-import service sequences file-hash
validation, record-stream limits/progress, domain planning, database conflict
discovery, domain conflict rejection, staging persistence, comparison and
summary construction, preview refresh, row retrieval, deletion, and confirmed
application. Application-owned ports return typed conflict/comparison facts;
the PostgreSQL adapter retains COPY, SQL, database pagination, and atomic
persistence operations. Preview fingerprints are compared with the
operational database within the serializable application transaction, and
canonical writes, audit insertion, and status transition commit or roll back
together. SQL migrations are versioned and checksummed; applied migrations
are not rewritten to change behavior.

## Frontend ownership

The web feature modules are authentication, academic administration, academic
imports, academic data access, projects, access control, student teams,
student submissions, teacher evaluations, results, guest access, server
administration, and branding. The application shell and feature workflows may
compose other features through their public `index.ts` entry points. Feature-
specific API calls, state, and presentation remain in the owning feature;
internal components are not cross-feature APIs.
