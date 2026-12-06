# Architecture Review

## Scope

This review describes the current checked-out implementation. CNTXT is a
modular monolith built with React/Vite, Express 5, TypeScript, PostgreSQL 19,
Better Auth, and npm workspaces. Its API and backend use `pg` for direct
PostgreSQL access. It is deployed as one web application, one API process, and
one database, not as microservices.

## Current responsibility map

| Capability              | Domain rules                                                                      | Application use cases and ports                                                                                                        | Infrastructure adapters                                                                                   | HTTP and frontend                                                                             |
| ----------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Projects and drafts     | `domain/projects` policies and draft rules                                        | `application/projects` service and project port                                                                                        | PostgreSQL project repository and focused query helpers                                                   | Express `projects` router; `features/projects`                                                |
| Academic administration | `domain/academic-admin` policies                                                  | `application/academic-admin` service and repository port                                                                               | Academic-administration PostgreSQL repository                                                             | Express `academic-admin` router; `features/academic-admin`                                    |
| Academic data           | No separate domain policy module                                                  | `application/academic-data` service and query ports                                                                                    | Focused catalog, group, curriculum, and integration-course PostgreSQL adapters                            | Express `academic-data` router; `features/academic-data` and consuming features               |
| Academic imports        | `domain/academic-imports` normalization, planning, conflict, and summary policies | `application/academic-imports` service sequences preparation, preview, refresh, retrieval, deletion, and confirmed apply through ports | PostgreSQL COPY staging, conflict/comparison facts, fingerprints, and atomic transactions; API CSV reader | Express `academic-imports` router; `features/academic-imports`                                |
| Access control          | `domain/access-control` permission policy                                         | `application/access-control` authorization service and repository port                                                                 | PostgreSQL access-control and audit persistence                                                           | Express `access-control` router; `features/access-control`                                    |
| Teams and submissions   | `domain/team-evaluation` team and submission policies                             | `application/team-evaluation` service and repository port                                                                              | PostgreSQL team/evaluation repository                                                                     | Express `team-evaluation` router; `features/student-teams` and `features/student-submissions` |
| Teacher evaluations     | `domain/team-evaluation` evaluation policies                                      | `application/team-evaluation` service                                                                                                  | PostgreSQL team/evaluation repository                                                                     | Express `team-evaluation` router; `features/teacher-evaluations`                              |
| Results                 | `domain/team-evaluation` result and publication rules                             | `application/team-evaluation` service                                                                                                  | PostgreSQL team/evaluation repository                                                                     | Express `team-evaluation` router; `features/results`                                          |
| Guest access            | Access-control and team/evaluation policies                                       | Access-control and team/evaluation application workflows                                                                               | PostgreSQL access-control and team/evaluation repositories                                                | Express access-control/team-evaluation routers; `features/guest-access`                       |
| Server administration   | `domain/server-administration` validation and policies                            | `application/server-administration` service and ports                                                                                  | PostgreSQL settings repository; API diagnostics and temporary-upload cleanup adapters                     | Express `server-administration` router; `features/server-administration`                      |
| OAuth settings          | `domain/server-administration` OAuth policies                                     | `application/oauth-settings` service and repository port                                                                               | API PostgreSQL settings adapter integrated with the Better Auth runtime                                   | Express `oauth-settings` router; server-administration feature                                |
| Branding                | `domain/server-administration` branding policy                                    | `application/branding` service and storage/audit ports                                                                                 | API filesystem storage and PostgreSQL audit persistence                                                   | Express `branding` router; `features/branding`                                                |
| Authentication          | Better Auth authentication and session behavior                                   | API resolves trusted authenticated actors; application policies authorize actions                                                      | Better Auth PostgreSQL-backed sessions and API auth integration                                           | Express Better Auth endpoints; `features/authentication`                                      |

`apps/api/src/server.ts` is the production composition root: it constructs
PostgreSQL adapters and application services and injects them through
`AppDependencies`. `apps/api/src/app.ts` configures Express, middleware,
Better Auth integration, trusted actor resolution, production routers, and
centralized error conversion. Route handlers do not construct PostgreSQL
repositories or issue SQL. `packages/backend` does not own HTTP routes or an
Express server.

## Legacy architecture checks

The Fetch router, Express-to-Fetch adapter, `CntxtRepository`, and the former
mixed access-control, academic-import, team-evaluation, server-settings, OAuth
settings, and CSV modules have been removed. Direct Express routers are the
single API transport. Architecture tests guard against reintroducing these
entrypoints and verify that SQL remains outside controllers and
domain/application layers.

## Data integrity and security boundaries

Better Auth owns authentication and database-backed sessions. HTTP resolves
trusted actors from verified sessions and passes identity information to
application services. CNTXT application services and policies own
authorization. Institutional identity verification and domain restrictions
are independently enforced. Sensitive operations, project ownership,
assigned-group access, explicit identity linking, administrator actions, and
audit attribution are enforced on the server, not by frontend visibility.

Academic import CSV normalization/planning, interpretation of database
conflicts, and summary calculations belong to pure domain policies. The
application service controls use-case sequencing through typed ports;
infrastructure owns SQL staging, conflict discovery, comparisons, fingerprints,
and atomic persistence. Preview staging does not mutate canonical records.
Import application is explicitly confirmed in the service, then rechecks
expiry and the preview fingerprint within a serializable transaction; canonical
writes, audit and status changes remain atomic. Omitted enrollments do not mean
cancellation. Project persistence maintains consent, enrollment and catalog
validation, version conflict detection, advisory locking, bulk writes, and
rollback. Student submission access checks current enrollment and its local
override, not only historical team membership.

## Verification evidence and limits

The standard `npm run test:all` runs typechecks, lint, formatting, unit tests,
and production API/web builds; it does not provision PostgreSQL or run browser
acceptance. PostgreSQL integration tests use dedicated databases and are
separate from that command. `TESTING.md` documents the current commands and CI
workflow.

The protected CSV browser acceptance workflow is preview-only and uses its
own Compose project and persistent test volume. If the PostgreSQL 19
old-volume guard rejects that volume, preserve it and report the blocker;
do not reset it as part of routine application testing. Google OAuth against
the external provider, live reverse-proxy/TLS behavior, deployment-specific
credentials and privileges, and external image vulnerability scanning
require their own environment-specific evidence and must not be inferred from
unit or mocked tests.
