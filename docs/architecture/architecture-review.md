# Architecture Review

## Scope

This review describes the current checked-out implementation. CNTXT is a
modular monolith built with React/Vite, Express 5, TypeScript, PostgreSQL 19,
Better Auth, and npm workspaces. It does not adopt a separate service,
framework, or ORM for each capability.

## Current responsibility map

| Capability                                             | Domain and application                                  | Infrastructure                                                        | HTTP and frontend                                                                      |
| ------------------------------------------------------ | ------------------------------------------------------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Projects and drafts                                    | `domain/projects`, `application/projects`               | PostgreSQL project repository and focused query helpers               | Express `projects` router; `features/projects`                                         |
| Academic records and identity links                    | `domain/academic-admin`, `application/academic-admin`   | Academic-admin PostgreSQL repository                                  | Express `academic-admin` router; `features/academic-admin`                             |
| Academic data                                          | Application service and query ports                     | Catalog, group, curriculum, and integration-course repositories       | Express `academic-data` router; consumed by academic/project features                  |
| Academic imports                                       | Import planning and application use cases               | Staging, COPY, fingerprints, progress, locks, and transactional apply | Express `academic-imports` router; `features/academic-imports`                         |
| Access control                                         | Permission policy and application authorization service | Access-control repository and audit persistence                       | Express `access-control` router; `features/access-control`                             |
| Teams, submissions, evaluations, results, guest access | Team/evaluation policies and application service        | Team/evaluation PostgreSQL repository                                 | Express `team-evaluation` router; owning student, teacher, results, and guest features |
| Server and OAuth administration                        | Domain policies and application services                | PostgreSQL settings adapter and API runtime adapters                  | Dedicated Express routers; `features/server-administration`                            |
| Branding                                               | Branding policy and application service                 | Filesystem storage and audit adapter                                  | Express `branding` router; `features/branding`                                         |
| Authentication                                         | Better Auth integration and trusted actor resolution    | Database-backed Better Auth sessions                                  | Express auth endpoints; `features/authentication`                                      |

`apps/api/src/server.ts` is the composition root. `apps/api/src/app.ts`
configures Express, middleware, routers, trusted actor/auth integration, and
centralized error conversion. `packages/backend/src/index.ts` no longer
contains the API router.

## Legacy architecture checks

The Fetch router, Express-to-Fetch adapter, `CntxtRepository`, and the former
mixed access-control, academic-import, team-evaluation, server-settings, OAuth
settings, and CSV modules have been removed. Direct Express routers are the
single API transport. Architecture tests guard against reintroducing these
entrypoints and verify that SQL remains outside controllers and
domain/application layers.

## Data integrity and security boundaries

Better Auth remains responsible for authentication and database-backed
sessions. Institutional identity verification and domain restrictions are
independently enforced. Authorization is checked on the server through
application services; project ownership, assigned-group access, explicit
identity linking, administrator actions, and audit attribution are not
delegated to frontend visibility.

Academic import staging and preview do not mutate canonical records. Import
application is explicit and transactional; omitted enrollments do not mean
cancellation. Project persistence maintains consent, enrollment and catalog
validation, version conflict detection, advisory locking, bulk writes, and
rollback. Student submission access checks current enrollment and its local
override, not only historical team membership.

## Verification evidence and limits

The repository's standard `npm run test:all` covers typechecks, lint,
formatting, unit tests, and API/web production builds. PostgreSQL tests are
opt-in and require a separate fresh test database. The API/authentication,
academic-administration, academic-import, and project lifecycle PostgreSQL
tests are run separately and must be reported independently from the standard
suite.

The protected CSV browser acceptance workflow is preview-only and uses its
own Compose project and persistent test volume. If the PostgreSQL 19
old-volume guard rejects that volume, preserve it and report the blocker;
do not reset it as part of routine application testing. Google OAuth against
the external provider, live reverse-proxy/TLS behavior, deployment-specific
credentials and privileges, and external image vulnerability scanning
require their own environment-specific evidence and must not be inferred from
unit or mocked tests.
