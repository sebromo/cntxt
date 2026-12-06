# Module Boundaries

| Module                                         | Responsibility                                                                           | Must not depend on                                                         |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `packages/shared`                              | Serializable transport contracts and browser-safe helpers                                | Express, React implementation details, PostgreSQL, backend implementations |
| `packages/backend/src/domain`                  | Pure academic, project, authorization, import, evaluation, and settings policies         | Application, infrastructure, HTTP, React, PostgreSQL                       |
| `packages/backend/src/application`             | Use cases, orchestration, authorization decisions, and application-owned ports           | Concrete infrastructure, Express, React, PostgreSQL clients                |
| `packages/backend/src/infrastructure/postgres` | SQL, persistence mapping, transactions, locks, COPY, and PostgreSQL adapters             | HTTP controllers, frontend                                                 |
| `apps/api/src/http/routes`                     | Express request parsing, trusted actor integration, service invocation, and HTTP mapping | SQL, PostgreSQL clients, concrete repositories                             |
| `apps/api/src/infrastructure`                  | API-specific infrastructure such as Better Auth adapters, file storage, and CSV reading  | Frontend                                                                   |
| `apps/api/src/server.ts`                       | Composition root that creates pools, adapters, services, and injects them                | Feature business logic in route handlers                                   |
| `apps/web/src/features/*`                      | Frontend workflow state, feature UI, and API orchestration                               | Backend implementations, PostgreSQL                                        |
| `apps/web/src/App.tsx`                         | Authentication bootstrap, navigation, layout, and feature composition                    | Backend implementations, PostgreSQL                                        |

## Dependency direction

```text
web ──► shared contracts / API client
                    │
                    ▼
Express + auth ──► application ──► domain
                       ▲
                       │
                application ports
                       ▲
                       │
              infrastructure adapters ──► PostgreSQL
```

The API composition root is the only runtime boundary that constructs
concrete infrastructure adapters. Application services receive ports, not
PostgreSQL pools or repositories. Better Auth authenticates requests; CNTXT
application services and policies authorize capabilities.

## Automated boundary checks

ESLint and `packages/backend/tests/architecture.test.ts` enforce or check:

- Shared, domain, application, infrastructure, HTTP, and frontend import
  restrictions.
- No SQL or PostgreSQL dependencies in domain/application modules.
- No PostgreSQL access, SQL, or repository imports in Express route modules.
- No backend implementation imports from the web application.
- Cross-feature imports use the owning feature's `index.ts` public entry point.
- No `fetchApi`, Express-to-Fetch bridge, `CntxtRepository`, or removed
  mixed-responsibility modules.
- PostgreSQL adapter construction is limited to `apps/api/src/server.ts`.

The architecture tests inspect source imports and responsibilities; directory
names alone are not treated as proof of compliance.

## Persistence ownership

Persistence is divided among focused adapters, including academic
administration, catalogs, groups/students/enrollments, curricula, integration
courses, imports, access control, projects/drafts, team/evaluation, server
settings, and database health. Project and import transactions, audit writes,
advisory locks, COPY, preview fingerprints, and version checks remain in
infrastructure. SQL migrations are versioned and checksummed; applied
migrations are not rewritten to change behavior.

## Frontend ownership

The web feature modules are authentication, academic administration, academic
imports, academic data access, projects, access control, student teams,
student submissions, teacher evaluations, results, guest access, server
administration, and branding. The application shell and feature workflows may
compose other features through their public `index.ts` entry points. Feature-
specific API calls, state, and presentation remain in the owning feature;
internal components are not cross-feature APIs.
