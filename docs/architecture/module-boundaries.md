# Module Boundaries

This is a guide to module ownership, not a proposed directory reorganization.
Backend application modules are independently testable with injected ports;
their unit tests do not start Express or PostgreSQL.

## Backend module responsibilities

| Module                                                  | Responsibility and main use cases                                                                                      | Main entities / persistence                                                                         | Public contract and dependencies                                                                                                | Authorization                                                                                                                                |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Projects (`application/projects`, `domain/projects`)    | Read projects, save submissions and versioned drafts; validate project and draft rules                                 | Projects, drafts; `ProjectRepository`                                                               | `@cntxt/backend/projects`; depends on project policy and the injected permission/repository ports, not access-control internals | `ProjectService` checks project permissions; repositories enforce ownership and group scope at persistence boundaries                        |
| Academic imports (`academic-imports`)                   | Prepare, inspect, refresh, delete, and explicitly apply academic import previews                                       | Import status, staged rows, conflicts, summary; `AcademicImportRepository`, `ActiveImportLeasePort` | `@cntxt/backend/academic-imports`; coordinates import domain policies through ports and injected repository/lease interfaces    | `academic.import` is checked by the service; applying requires confirmation and a ready, current preview                                     |
| Academic administration (`academic-admin`)              | Read and edit institutional records, apply/remove local overrides, audit changes, and link/unlink teacher identities   | Academic records, overrides, audit history, teacher identity links; `AcademicAdminRepository`       | `@cntxt/backend/academic-administration`; policy and repository interfaces are feature-owned                                    | Academic-management permission is required for records; identity-link operations additionally require administrator authorization            |
| Academic data (`academic-data`)                         | Read catalogs, curricula, assigned groups, students, and integration-course matches                                    | Catalog, curriculum, group, student, integration-course read models; focused query ports            | `@cntxt/backend/academic-data`; depends on its query ports and injected access-control capability                               | Service and persistence queries constrain group/student results to the authenticated teacher and active period                               |
| Access control (`access-control`)                       | Resolve site access, roles and permissions; administer roles, student links, and guest project access                  | Site roles, permissions, student links, guest access; `AccessControlRepository`                     | `@cntxt/backend/access-control`; exports the service, repository/authorization ports, and role policy types                     | Administrator-only mutations are checked by the service; project and site authorization are injected through explicit ports                  |
| Teams, submissions, and evaluations (`team-evaluation`) | Select student teams, read/write submissions, evaluate assigned teams, publish/read results, and serve guest summaries | Teams, submissions, evaluations, published results; `TeamEvaluationRepository`                      | `@cntxt/backend/team-evaluation`; uses academic group queries and authorization through injected ports                          | Service checks student, teacher, evaluator, and guest capabilities; persistence enforces enrollment, assignment, and publication constraints |
| Server administration (`server-administration`)         | Manage general/session/maintenance settings, cleanup, diagnostics, and database health                                 | Server settings and runtime diagnostics; settings and health ports                                  | `@cntxt/backend/server-administration`; injected settings, runtime, cleanup, and diagnostics ports                              | Administrator authorization is checked by the service                                                                                        |
| OAuth settings (`oauth-settings`)                       | Initialize, read, and update the installation's authentication provider settings                                       | OAuth settings; `OAuthSettingsRepository`                                                           | `@cntxt/backend/oauth-settings`; depends on its repository port and access-control capability                                   | Updates require administrator authorization                                                                                                  |
| Branding (`branding`)                                   | Read, validate, replace, and remove the site logo and home banner; read and update the validated site color theme      | Branding images, MIME types, and theme; `BrandingStoragePort`, audit port                           | `@cntxt/backend/branding`; storage and audit are injected ports                                                                 | Administrator authorization is checked before writes; theme colors are checked for WCAG AA text contrast                                     |

Identity management is deliberately not a single persistence module: Better
Auth in the API authenticates users and manages sessions; teacher-to-account
links belong to academic administration, student-to-account links belong to
access control, and team/evaluation workflows consume those established
identities. The shared PostgreSQL identity-reconciliation adapter creates links
only for verified, allowlisted accounts with a unique exact match to an
actively assigned imported academic identity. It runs from authenticated
access-control requests and within the academic-import application transaction;
ambiguous or conflicting claims are audited rather than assigned arbitrarily.

For each application module, the feature service owns use-case sequencing and
business authorization; domain policies own pure rules; application ports
describe required capabilities; PostgreSQL adapters own SQL and transaction
implementation. Controllers only parse/validate HTTP input, resolve the
trusted actor, invoke a service, and map results/errors to HTTP responses.
They do not query repositories or decide business rules.

`domain/server-administration/` is the shared domain home for installation
settings, OAuth-settings validation, and branding-image rules. The OAuth and
branding application services consume those pure policies; this is a shared
domain dependency, not a dependency on another service or its persistence.

## Public backend exports

`packages/backend/package.json` has no wildcard export. Its root entry exposes
only `BackendEnv` and `applyMigrations`; feature subpaths expose the relevant
service and its consumer-facing types/ports:

| Export                                                                                                                                                                                | Intended consumer                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `@cntxt/backend/projects`, `academic-imports`, `academic-administration`, `academic-data`, `access-control`, `team-evaluation`, `server-administration`, `oauth-settings`, `branding` | API composition, HTTP route typing, and API infrastructure that consumes those feature contracts                  |
| `@cntxt/backend/composition`                                                                                                                                                          | Production composition in `apps/api/src/server.ts`; explicit PostgreSQL adapter constructors and the import lease |
| `@cntxt/backend/database`                                                                                                                                                             | API startup/provisioning checks that assert PostgreSQL 19                                                         |
| `@cntxt/backend/shared`                                                                                                                                                               | Shared application error and database-health port                                                                 |

The public entry files under `packages/backend/src/public/` are the only
supported route to feature contracts from outside the backend package. Do not
add adapter details to a feature entry point; the composition export is the
intentional exception needed by the API composition root. The architecture
test checks the manifest, rejects unlisted subpaths and private implementation
imports, and restricts composition access to the production API composition
root. Tests may construct adapters explicitly when testing their integration.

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
