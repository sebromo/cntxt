# CNTXT Architecture Review

## Scope and evidence

This review describes the workspace as inspected on the `cntxt_cloudflare`
branch and distinguishes current behavior from target responsibilities. The
MathEng reference was inspected at its public `main` branch, including its
`domain/`, `features/`, `server/`, `shared/`, architecture ADRs, Dockerfile,
production migration script, test commands, and CI workflow.

MathEng demonstrates useful boundaries, explicit tests, a separate one-shot
migrator, non-root runtime containers, and documentation that calls out known
limits. CNTXT retains React, Express, PostgreSQL, npm workspaces, Better Auth,
and the existing SQL migration system; copying MathEng's Next.js or Drizzle
choices would not improve CNTXT's architecture.

## Initial architecture

- `apps/web` is a Vite/React application. The main teacher workflow is in
  `App.tsx`; administration and CSV-import UI are in `AdminPanel.tsx`; the
  browser API wrapper is in `api.ts`.
- `apps/api` configures Express, Better Auth, OAuth settings, request logging,
  multipart CSV uploads, temporary-file cleanup, and conversion between
  Express requests and the backend Fetch API.
- `packages/backend/src/index.ts` is both a Fetch router and a workflow
  coordinator. It authenticates trusted users passed from the API, validates
  request data, authorizes operations, invokes backend functions, and maps
  errors to HTTP responses.
- `packages/backend/src/academic-admin.ts` contains administrative rules and
  PostgreSQL operations. `academic-loads/` contains import planning and
  staging/application workflows.
- `packages/backend/src/repositories/cntxt.ts` is an 868-line repository
  containing catalog, group, student, curriculum, project, draft, and SQL
  mapping responsibilities.
- `packages/shared` contains transport/domain TypeScript types and handwritten
  runtime validation. Some API response types are also declared in the web
  package.
- PostgreSQL SQL migrations are versioned in
  `packages/backend/src/db/migrations/`; the runner maintains a version and
  checksum ledger and serializes migration work with an advisory lock.

## Weaknesses found

1. There is no distinct domain/application/infrastructure module boundary in
   the backend. The Fetch router imports persistence-facing services directly,
   while administrative and import services contain both rules and SQL.
2. `CntxtRepository` groups unrelated persistence areas. This makes changes to
   projects, academic catalogs, and group access harder to review and test in
   isolation.
3. Express controllers and backend Fetch routing form two transport layers.
   The adapter is useful for retaining the current HTTP handler tests, but the
   backend router is not a transport-neutral application layer.
4. Shared request/response schemas are incomplete. Handwritten validators
   exist, but several frontend-only API interfaces are not inferred from one
   runtime contract.
5. The frontend is organized around a small number of large components rather
   than clearly separated feature workflows.
6. The configured `test:all` command covers TypeScript, unit tests, and builds.
   PostgreSQL integration tests are opt-in, and the repository has one
   Playwright import-preview spec rather than the full workflow suite described
   in the mission. No GitHub Actions workflow was present at inspection time.
7. Root `lint` was only a partial TypeScript check; root scripts had no
   `format:check`, `test:integration`, or `test:e2e` command.
8. The two Compose files duplicated application services. Before this change,
   both ran migrations in the API container and supplied its process with the
   migrator URL before unsetting it.
9. Node and container configuration targeted Node 22; the API runtime image
   ran as root, and the Nginx image used the root-capable default image.
10. Backup guidance explicitly said restore verification was incomplete.

The original academic workflow remains a critical invariant rather than a
refactoring opportunity: staged previews do not mutate canonical records;
only explicit cancellation deactivates an enrollment; imports are applied
transactionally; conflict, idempotency, audit, identity-link, and project
version checks must be preserved. The CSV staging allowlist excludes personal
contact information.

## Target module map

| Responsibility                                   | Intended owner                         | Current state                                                                            |
| ------------------------------------------------ | -------------------------------------- | ---------------------------------------------------------------------------------------- |
| Academic invariants and pure normalization       | `packages/backend/src/domain/`         | Shared validation and academic-load planning contain portions; no complete domain module |
| Use cases and authorization-aware workflows      | `packages/backend/src/application/`    | Import/admin services and Fetch routing are interleaved                                  |
| PostgreSQL and external adapters                 | `packages/backend/src/infrastructure/` | SQL migrations and `repositories/` exist; several services still issue SQL               |
| HTTP transport, auth, config, logging, lifecycle | `apps/api/src/`                        | Express and Better Auth are here; some transport/workflow logic remains central          |
| UI workflows and state                           | `apps/web/src/features/`               | Main teacher and admin workflows remain in large components                              |
| Runtime-validated transport contracts            | `packages/shared/src/`                 | Types and handwritten validation exist; not every API surface shares a schema            |

Dependency direction should be domain → none of the other layers, application
→ domain/interfaces, infrastructure → application/domain interfaces, API → use
cases and shared contracts, and web → shared contracts only. This target map
does not imply that every boundary has already been implemented or mechanically
enforced.

## Changes implemented in this milestone

- Added one-shot `migrate` services to both Compose modes. Application and
  Better Auth migrations complete before the API starts; failure blocks API
  startup.
- Configured the API and one-shot migration task to use a single
  `DATABASE_URL`; the `cntxt` account owns the database and application schema.
- Changed first-admin and admin-allowlist provisioning commands to use the
  same database URL as the API.
- Moved the API and frontend build/runtime to Node 26 and configured the API
  image to run as the built-in non-root `node` user.
- Switched the frontend runtime to the unprivileged Nginx image and its
  unprivileged port. The production frontend keeps same-origin `/api` routing
  and no longer requires a Vite API URL build argument.
- Updated the deployment and testing instructions to describe these behaviors.
- Added root ESLint and Prettier checks, a Node 26 GitHub Actions workflow,
  isolated PostgreSQL integration jobs, dependency auditing, Docker image
  builds, and Trivy scans for high and critical vulnerabilities.
- Kept a dedicated one-shot migration task and application advisory locks
  while simplifying application and test database access to one account per
  database. Retained a read-only restore verifier for isolated PostgreSQL
  databases.
- Updated the academic-import integration guard to use the same test account
  for migrations and runtime operations.
- Hardened the final API and web runtime images by upgrading base-image
  packages and removing npm/npx from the API runtime. Local high/critical
  Trivy scans passed, and a post-hardening Compose smoke test verified
  migration gating, API health, and non-root API/web process identities.

## Remaining work and limits

The backend has not yet been split into application use cases and focused
repositories. The shared contracts have not been comprehensively migrated to a
single schema library. Feature-sized React extraction and comprehensive
PostgreSQL integration coverage remain outstanding. ESLint currently enforces
selected import restrictions, but does not yet enforce the full domain,
application, infrastructure, API, and web dependency model. CI now runs the
implemented checks, but does not run Playwright; the repository still has only
the import-preview spec rather than the requested multi-workflow E2E suite.

Migration and restore verification passed against disposable synthetic
PostgreSQL 17 databases, including a separate restore target. No
institutional/production database or operator-provided backup was accessed.
The operator must use a separate disposable restore database and an
approved off-host encrypted backup destination.
