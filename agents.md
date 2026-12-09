# CNTXT — Repository Engineering Instructions

These instructions define the permanent engineering standards for this repository. Follow them for all development and maintenance work.

For the current task, the user may provide a more specific implementation brief. Treat that brief as the task scope, while preserving the rules below.

## 1. Understand the actual project before changing it

CNTXT is an academic project-management and institutional-data application.

The intended architecture is a TypeScript modular monolith:

- Node.js 26 API using TypeScript and Express 5.
- React + TypeScript frontend built with Vite.
- PostgreSQL 19 persistence accessed with `pg`.
- npm workspaces.
- Shared contracts and validation.
- Better Auth for authentication.
- Docker Compose for deployment.

The repository has evolved through different implementations and branches. Do not assume that old documentation, audit reports, previous conversations, or remote branches exactly represent the current workspace.

Before making significant changes:

1. Inspect the actual source tree, package manifests, lockfile, scripts, and Git state.
2. Read the relevant architecture, deployment, and testing documentation.
3. Trace the affected functionality from the frontend through the API to persistence.
4. Identify existing behavior and tests that must remain valid.
5. Prefer evidence from current code and executable tests over assumptions in documentation.

Use `https://github.com/sebromo/matheng` as an architectural quality reference. Learn from its modular boundaries, TypeScript discipline, database practices, testing, CI, Docker, and documentation. Do not copy its framework or introduce unnecessary complexity.

## 2. Architectural principles

Build a modular monolith, not microservices.

Keep the application cohesive and deployable as one product. Separate responsibilities internally without creating unnecessary packages, services, queues, or infrastructure.

Maintain clear boundaries between:

- **Domain:** business entities, invariants, and rules.
- **Application:** use cases, workflows, and orchestration.
- **Infrastructure:** PostgreSQL, repositories, transactions, migrations, file storage, and external integrations.
- **API:** HTTP routes, controllers, middleware, authentication integration, and response mapping.
- **Web:** React features, UI state, presentation, and API clients.
- **Shared:** transport contracts, runtime schemas, and reusable types that are genuinely shared.

Enforce dependency direction:

- Domain must not depend on Express, React, PostgreSQL, or infrastructure.
- Application must not depend on HTTP frameworks or frontend modules.
- Infrastructure must not depend on frontend code.
- API controllers must not contain SQL or substantial business logic.
- Frontend code must not import server-only modules.
- Shared contracts must not depend on application or infrastructure implementations.

Prefer explicit interfaces at meaningful boundaries. Do not introduce abstractions that merely wrap one function or rename existing code without improving separation, testability, or maintainability.

Keep HTTP controllers thin. They should authenticate, validate, invoke application use cases, and map results to HTTP responses.

Keep repositories focused on persistence. Put business decisions in domain or application code, not inside SQL repositories or React components.

## 3. TypeScript and code quality

Use TypeScript consistently across the application.

- Preserve strict TypeScript settings.
- Prefer inferred types from authoritative runtime schemas.
- Validate untrusted input at runtime.
- Avoid `any`, unsafe type assertions, `@ts-ignore`, and non-null assertions unless there is a documented and justified reason.
- Do not duplicate request/response definitions between frontend and backend.
- Avoid circular dependencies and hidden side effects.
- Keep modules cohesive and reasonably sized.
- Make error handling explicit and consistent.
- Use asynchronous operations safely; do not leave unhandled promises.
- Use the repository's package manager and preserve its lockfile consistency.

Do not silence compiler, linter, or test errors to obtain a passing build. Fix the underlying issue or document a genuine limitation.

## 4. Preserve academic and institutional data semantics

CNTXT handles institutional academic information. Data integrity and authorization take precedence over convenience.

Never casually change existing academic rules, import behavior, database constraints, or authorization semantics during refactoring.

In particular:

- An omitted enrollment in an import must not automatically mean cancellation.
- Only explicit cancellation data may deactivate an enrollment.
- Import preview must not mutate canonical academic records.
- Applying an accepted import must be transactional.
- Duplicate and repeated imports must be handled safely.
- Conflicting teacher assignments must never silently assign a group to the wrong teacher.
- Local academic overrides must remain effective and discrepancies must be visible.
- Stale previews and concurrent modifications must be detected.
- Administrative changes must remain attributable and auditable.
- Do not add unnecessary storage of student personal contact information.

Preserve project ownership, teacher/group relationships, student access restrictions, draft behavior, submission behavior, and version/concurrency rules.

Before changing one of these behaviors, inspect its current implementation and tests. Add regression tests that demonstrate the intended behavior.

## 5. Authentication and authorization

Treat authentication and authorization as security boundaries, not UI features.

Preserve Better Auth and database-backed sessions unless a specific, demonstrated issue requires a change.

- Verify institutional email identity and domain independently.
- Never treat an OAuth hosted-domain hint as proof of authorization.
- Do not allow unrestricted public registration.
- Keep the Better Auth account as the authoritative user identity; use exact normalized institutional-email matches only to resolve supplementary academic records.
- Never infer or change site roles from academic records, imports, email matches, or legacy identity-link tables; administrators assign ordinary roles explicitly.
- Enforce teacher access to assigned groups and projects on the server.
- Enforce administrative privileges on the server.
- Do not rely on hidden buttons or frontend route guards as authorization.
- Protect session cookies and state-changing operations.
- Keep OAuth secrets and credentials server-side.

Add tests for both allowed and denied access. Test direct API access, not only the corresponding UI.

## 6. PostgreSQL and database changes

PostgreSQL is the persistence layer. Application code must not depend on where PostgreSQL is installed.

Support both:

1. A self-contained Compose deployment with its own PostgreSQL service.
2. A deployment where the API uses an independently managed PostgreSQL instance.

Use configuration such as `DATABASE_URL`; do not hard-code hostnames, database locations, or credentials.

Preserve CNTXT's dedicated database/schema and use configured connection URLs.
The current Compose deployment uses one `cntxt` account and the same
`DATABASE_URL` for the one-shot migration service and API; the official
PostgreSQL image makes its initial `POSTGRES_USER` a superuser. Do not describe
the current deployment as having separate runtime and migration roles.

- Never add credentials beyond the current deployment model without updating
  the deployment configuration and its documentation together.
- Keep database access private and protect the shared connection credentials.
- Do not make application logic depend on PostgreSQL's installation location.
- Do not reuse Moodle's database or database role.
- Never use a production or institutional database for automated tests.

Preserve the existing SQL migration history, migration ledger, checksums, and safety mechanisms.

Never edit, reorder, or delete an already-applied migration to change its behavior. Add a new migration instead.

Migrations must be explicit, repeatable, ordered, and safe for existing data. Do not drop, truncate, or overwrite application data as a shortcut.

Test both fresh-database installation and upgrades from the existing schema.

## 7. Docker and deployment

Docker images and Compose configurations are production deployment mechanisms, not substitutes for application architecture.

- Use reproducible multi-stage builds.
- Keep development dependencies and build tools out of production images.
- Run application processes as non-root users where practical.
- Use persistent storage for database data.
- Include appropriate health and readiness checks.
- Handle shutdown and in-flight requests cleanly.
- Keep secrets out of images, build arguments, committed files, and logs.
- Do not expose PostgreSQL publicly by default.
- Keep application ports bound to loopback by default for self-hosted deployments.
- Make local development and production deployment configurations explicit.
- Avoid duplicating Compose definitions in ways that allow deployment modes to drift.

The external-PostgreSQL deployment must account for container networking correctly. Inside a container, `localhost` refers to that container, not the Docker host.

Do not modify the user's actual `eduwelding` host, Moodle installation, PostgreSQL server, Cloudflare Tunnel, or production data during repository development unless the user explicitly requests a deployment operation.

## 8. Testing and validation

Tests are part of implementation, not an optional final activity.

Read and follow:

- `TESTING.md`.
- `.github/copilot-instructions.md` when using Copilot.
- The scripts and Compose configuration referenced by those documents.

Use `npm run test:e2e` for local PostgreSQL integration and browser acceptance. The runner creates fresh PostgreSQL 19 databases with synthetic fixtures and removes its exact temporary container and anonymous data volume automatically. Do not use persistent test databases, operational databases, or the normal application Compose database.

For code changes:

- Add or update tests for changed behavior.
- Run relevant targeted tests during development.
- Run the complete required validation suite before declaring completion.
- Use isolated, synthetic test data.
- Verify both positive and negative authorization cases.
- Distinguish unit tests, integration tests, browser tests, builds, and operational checks.

A successful type check or image build is not proof that the application works.

Never claim a test passed unless it was actually executed and its result inspected. Never silently skip a failing or inconvenient test. Report environmental blockers precisely.

If the test workflow, migration lifecycle, Compose topology, or test ports change, update the scripts, `TESTING.md`, and `.github/copilot-instructions.md` together. Preserve database isolation and automatic cleanup.

## 9. Security, privacy, and reliability

- Validate all untrusted input on the server.
- Use parameterized database operations.
- Apply least privilege.
- Keep secrets out of source control and tool output.
- Never print passwords, tokens, cookies, OAuth secrets, or complete environment files.
- Redact credentials and personal information from logs.
- Avoid logging student records or complete CSV row contents.
- Apply appropriate request and upload size limits.
- Clean up temporary files.
- Use consistent error responses without exposing stack traces or internal secrets to clients.
- Use structured logs with sufficient operational context.
- Handle database failures and shutdown predictably.

Do not weaken security controls to make local testing easier.

## 10. Documentation

Documentation must describe what the code actually does.

When changing architecture, database behavior, deployment, security, or testing:

- Update the relevant documentation in the same change.
- Keep commands and environment-variable names accurate.
- Explain important architectural decisions and trade-offs.
- Distinguish implemented capabilities from future plans.
- Do not claim backup, restoration, security, or deployment validation that has not been performed.

Prefer concise, executable instructions over aspirational descriptions.

## 11. Git and change management

Protect existing work and repository history.

- Inspect Git status and branch history before substantial changes.
- Never overwrite uncommitted user changes.
- Never use destructive reset or clean operations to simplify a task.
- Never force-push.
- Do not commit secrets, generated runtime data, database files, or local environment files.
- Keep commits coherent and use descriptive messages.
- Review the final diff for unrelated changes, accidental deletions, and generated files.
- Do not claim a branch was pushed or updated without verifying the remote state.

Only publish to a branch when the user has explicitly requested it. When publication to `main` is requested, preserve existing history and use a safe merge/push workflow.

## 12. How to execute engineering tasks

Do not stop after producing an architecture review or implementation plan when the user has requested implementation.

Work incrementally:

1. Inspect the relevant implementation and current Git state.
2. Identify the behavior and boundaries affected.
3. Make a focused change.
4. Add or update tests.
5. Run the appropriate checks.
6. Review the diff.
7. Update documentation.
8. Continue until the requested scope is implemented or a concrete blocker is reached.

Avoid unnecessary rewrites and unrelated cleanup. Prefer small, verifiable improvements that preserve application behavior.

When a requirement is ambiguous, first use the repository, existing behavior, and documented decisions to resolve it. Ask the user only when a decision materially affects data, security, product behavior, or an irreversible operation.

At completion, report:

- What changed.
- Important architectural decisions.
- Tests and commands actually executed.
- Results and failures.
- Unverified areas and blockers.
- Database or deployment actions not performed.
- Git branch, commit, and remote publication status.

Be precise. Do not overstate completion.