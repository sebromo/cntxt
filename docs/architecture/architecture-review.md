# CNTXT Architectural Maturity Review

## Scope and evidence

This review describes the current CNTXT workspace on its checked-out `main`
branch. It is based on the source, imports, SQL ownership, workspace scripts,
tests, architecture documentation, and Git state—not on the older
`cntxt_cloudflare` snapshot.

The public `sebromo/matheng` `main` branch was inspected as a structural
reference, including its `domain/`, `features/`, `server/services/`,
`server/repositories/`, architecture overview, and module-boundary document.
The relevant ideas are explicit pure domain modules, service/port boundaries,
feature ownership, and honest status reporting. CNTXT does not adopt its
Next.js or Drizzle stack.

## Current responsibility map

| Area                                                                                     | Actual responsibility and coupling                                                                                                                                                                               |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/src/app.ts`                                                                    | Express setup, Better Auth session integration, selected server/admin routes, CSV upload handling, maintenance checks, request adaptation, and the remaining generic Express-to-Fetch bridge                     |
| `apps/api/src/server.ts`                                                                 | Runtime composition: PostgreSQL pool, auth/settings stores, server startup, and shutdown; composes project and academic-administration PostgreSQL adapters and application services                              |
| `apps/web/src/App.tsx`                                                                   | Authentication shell, navigation, project-editor presentation, and several feature workflows; project data loading/saving state now belongs to a feature hook                                                    |
| `apps/web/src/AdminPanel.tsx`, `ServerAdminPanel.tsx`, `PortalViews.tsx`                 | Large academic administration, server administration, student/guest/results, and evaluation presentation modules                                                                                                 |
| `packages/backend/src/index.ts`                                                          | Fetch router, endpoint authentication/authorization coordination, request validation, response mapping, and calls into backend workflows; project and academic-record administration endpoints have been removed |
| `packages/backend/src/application/academic-admin/`                                       | Academic-record and identity-link use-case orchestration through application-owned ports                                                                                                                         |
| `packages/backend/src/infrastructure/postgres/repositories/academic-admin-repository.ts` | Academic-record, override, audit, and teacher-identity-link SQL persistence                                                                                                                                      |
| `packages/backend/src/access-control.ts`                                                 | Site roles, permission rules, authorization queries, identity-link operations, and role persistence                                                                                                              |
| `packages/backend/src/academic-loads/plan.ts` and `service.ts`                           | Import planning/validation and the staged PostgreSQL import workflow, including persistence and transactional apply                                                                                              |
| `packages/backend/src/team-evaluation.ts`                                                | Team eligibility, selection/submission/evaluation rules, authorization, and PostgreSQL operations                                                                                                                |
| `packages/backend/src/infrastructure/postgres/repositories/cntxt.ts`                     | SQL-backed academic catalog, group, and student operations; project and draft persistence now has a focused adapter                                                                                              |
| `packages/shared/src/domain.ts`                                                          | Shared serializable DTOs and API data shapes                                                                                                                                                                     |
| `packages/shared/src/validation.ts`                                                      | Browser-safe institutional email-domain normalization and matching; project business validation was moved to backend domain                                                                                      |

Before this change, project draft normalization/privacy and project registration
validation lived in `packages/shared/src/validation.ts`; project API endpoints
were in the Fetch router; their persistence, academic-reference checks,
versioning, and transaction logic were in `CntxtRepository`; and project
loading/saving state and API orchestration lived in `App.tsx`.

## Implemented architecture slice

The following project operations now form a transport-neutral application
slice:

```text
apps/web/src/features/projects/useProjectWorkflow.ts
  -> shared DTOs and apps/web/src/api.ts
  -> apps/api/src/http/routes/projects.ts
  -> packages/backend/src/application/projects/project-service.ts
  -> packages/backend/src/domain/projects/project-policy.ts
  -> packages/backend/src/application/ports/project-repository.ts
  -> packages/backend/src/infrastructure/postgres/repositories/
```

Implemented behavior:

- Moved project registration validation, payload parsing, draft normalization,
  and the consent-dependent removal of student identifiers into pure backend
  domain functions.
- Added a project use-case service, application-owned repository and
  permission ports, and application errors without HTTP status codes.
- Added a PostgreSQL adapter; the legacy PostgreSQL repository is now located
  under infrastructure and implements its existing SQL behavior.
- Migrated draft listing/saving and project read/save routes from the Fetch
  router to direct Express routes. The API composition root injects the
  service. These project paths are no longer implemented in the Fetch router.
- Moved project context, group selection, loading, saving, and draft state out
  of `App.tsx` into a projects feature hook without changing the user-facing
  flow.
- Added ESLint import restrictions for shared, domain, application,
  infrastructure, HTTP-controller, and frontend dependency directions.
- Added domain, application, and Express-route tests covering privacy
  normalization, project validation, permission checks, group conflicts,
  HTTP error mapping, and response behavior.

`PostgresProjectRepository` now owns project and draft SQL operations directly:
group authorization, transactional saves, advisory locks, validation queries,
version conflicts, audit/bulk writes, and draft deletion. It shares only
focused PostgreSQL query helpers for catalog and authorized-group lookup with
the academic repository. `CntxtRepository` no longer contains project or
draft persistence methods. The project transport still uses shared DTO types,
and most other backend capabilities remain in the legacy structure.

## Preserved behavior and scope

The existing project SQL transaction, advisory lock, group assignment check,
catalog validation, enrolled-student validation, integration-group
verification, consent check, project/draft version conflict checks, audit
behavior, bulk writes, and draft deletion after project registration remain in
the existing persistence implementation. The import pipeline, evaluation
transactions, database schema, migration history, Compose files, and
production infrastructure were not changed.

## Implemented academic-administration slice

Academic record listing/creation, local override updates/removal, audit-history
reads, and teacher identity linking now use pure domain policies, an
application service with repository/access ports, a focused PostgreSQL
adapter, and direct Express routes. The existing HTTP paths, pagination,
permissions, attribution, override behavior, and audit payload semantics are
preserved. These routes are no longer implemented in the legacy Fetch router.

This is not a complete academic-administration migration: CSV import/preview/
apply workflows remain separate in the existing academic-load service and
Fetch/API upload path. Site-role/access-control operations and broader
academic catalog persistence also remain outside this slice. No database,
migration, deployment, or CSV acceptance workflow was changed.

Project read/write routes require a verified institutional session and the
server-side `project.register` permission. The draft-summary route preserves
its previous behavior: it requires the verified institutional session and
returns only rows scoped by the repository's teacher/group lookup. Project
writes continue to enforce teacher group assignment in the repository. API tests exercise the new
Express route and fake-port application behavior; PostgreSQL integration and
browser acceptance are separate gates and must not be inferred from unit
tests.

## Prioritized migration roadmap

1. **Remaining academic administration**
   - Migrated: academic record operations, local overrides, audit history, and
     teacher identity linking now use the domain/application/infrastructure/
     Express slice described above.
   - Remaining: CSV imports and the separate web feature/presentation
     extraction; site-role/access management has its own migration item.
   - Risks/tests: preserve staged preview/apply guarantees, non-mutating
     previews, explicit cancellation semantics, and direct API authorization
     while moving the import workflow.

2. **Access control and institutional identity**
   - Current: `packages/backend/src/access-control.ts`,
     `apps/api/src/auth.ts`, and admin routes in `packages/backend/src/index.ts`.
   - Target: pure role/permission policies, application identity-linking and
     role-management use cases, access-control repository port/adapter, and
     direct Express routes.
   - Risks/tests: retain administrator privileges, configurable permissions,
     explicit identity linking, verified institutional identity, and denied
     direct API access.

3. **Academic imports**
   - Current: `packages/backend/src/academic-loads/plan.ts`,
     `packages/backend/src/academic-loads/service.ts`,
     `apps/api/src/academic-csv.ts`, and API upload handling in `app.ts`.
   - Target: pure import domain planning, application preview/apply
     orchestration, import/staging ports, PostgreSQL staging/transaction
     infrastructure, and dedicated HTTP controllers.
   - Risks/tests: retain staged non-mutating previews, explicit confirmation,
     fingerprints/expiration/stale-preview checks, transactional application,
     omitted-enrollment retention, explicit-only cancellation, CSV streaming,
     COPY, locks, row limits, and diagnostics. Run isolated PostgreSQL import
     integration tests and the documented disposable CSV preview acceptance
     only for changes to this workflow; never confirm fixture application.

4. **Team selection and evaluation**
   - Current: `packages/backend/src/team-evaluation.ts`,
     `packages/backend/src/index.ts`, and `apps/web/src/PortalViews.tsx`.
   - Target: team/evaluation domain policies, application use cases and ports,
     focused PostgreSQL adapters, Express controllers, and
     `features/teams/` / `features/evaluations/`.
   - Risks/tests: preserve enrollment eligibility, team constraints, advisory
     locks, transactions, published-evaluation immutability, scoring,
     submission/publication, guest access, and both allowed and denied API
     behavior.

5. **Server administration and settings**
   - Current: `apps/api/src/server-settings-store.ts`,
     `apps/api/src/oauth-settings-store.ts`, and server UI panels.
   - Target: settings application ports/use cases, persistence adapters,
     smaller Express controllers, and `features/server-admin/`.
   - Risks/tests: keep secrets server-side, admin checks, audit attribution,
     maintenance protections, and existing settings validation; run API tests.

6. **Remaining frontend feature extraction**
   - Current: `App.tsx`, `AdminPanel.tsx`, `ServerAdminPanel.tsx`, and
     `PortalViews.tsx`.
   - Target: feature-owned components, hooks, and state for results,
     student/guest workspaces, evaluation, administration, and server
     settings; reduce `App.tsx` to shell and composition.
   - Risks/tests: retain navigation permissions and user experience. Add
     feature-level component/workflow tests as modules are extracted, then
     run the relevant browser workflows.

7. **Repository and transport completion**
   - Current: broad `CntxtRepository` for academic catalog/group/student
     operations, non-project operations in the Fetch
     router, and mixed SQL/business logic in several backend services.
   - Target: cohesive academic, project, import, access-control,
     team/evaluation, and audit repositories; direct Express endpoints; remove
     the Fetch compatibility adapter when all routes are migrated.
   - Risks/tests: do not rewrite SQL transaction boundaries or migrations
     during file moves. Exercise repository mapping, concurrency, migration,
     authentication, and API error-contract tests before removing the adapter.

## Validation status

See the task delivery report for the commands actually run in this working
tree. The canonical full validation command is `npm run test:all`; isolated
PostgreSQL integration and browser/CSV acceptance are separately documented
in `TESTING.md` and are not implied by that command.
