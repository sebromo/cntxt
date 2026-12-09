# CNTXT — Testing Strategy and Execution Policy

## 1. Testing Principles

Testing must be proportional to the scope and risk of a change.

Do not execute the complete test suite after every edit. Use the smallest relevant test first and progressively increase coverage as implementation work reaches a stable milestone.

The objectives are:

- Fast feedback during development.
- Strong regression protection.
- Reliable database and browser acceptance testing.
- Minimal redundant test execution.
- No accidental interaction with institutional or production data.

Tests are part of implementation. Do not postpone all testing until the end, but do not repeatedly execute unrelated tests.

### 1.1 Test Execution Levels

Use these levels in increasing order of cost.

| Level                           | Scope                                                        | When to execute                                                   |
| ------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------- |
| 0 — No application tests        | Documentation, comments, formatting-only changes             | When executable behavior is unchanged                             |
| 1 — Targeted checks             | One affected test file, module, workspace, or static check   | After a coherent, localized code change                           |
| 2 — Related integration tests   | PostgreSQL, authentication, repository, or transaction tests | When the changed behavior depends on those components             |
| 3 — Relevant browser acceptance | Actual UI workflows in an isolated environment               | When a user-visible workflow or integration path changes          |
| 4 — Full validation             | `npm run test:all` and other required final gates            | At a completed implementation milestone and before final delivery |

Do not jump to Level 4 for every small modification.

A punctuation-only documentation change, comment change, or unrelated Markdown edit does not justify running application tests. Run a documentation or formatting check only when one is available and relevant.

A change to executable TypeScript is different: determine whether it affects parsing, types, logic, contracts, or runtime behavior and select the corresponding check.

### 1.2 Incremental Development Workflow

For each logical implementation task:

1. Identify the affected files, packages, dependencies, and application behavior.
2. Identify the smallest test that covers the changed behavior.
3. Make a coherent group of related edits before testing. Do not test after every individual line edit.
4. Run the selected targeted checks.
5. Fix failures and rerun the failed test or the smallest affected test group.
6. Continue implementation without repeating successful, unrelated checks.
7. Run broader tests when the affected functionality is complete.
8. Run the full validation suite before declaring a substantial implementation task complete.

For large refactors, use independently testable milestones. Validate each affected architectural layer at the milestone boundary, then perform full validation at the end.

Do not run the full suite repeatedly just because a test failed. Diagnose the failure, make the correction, and rerun the failed test first. Expand validation only when the correction affects additional functionality.

### 1.3 Test Selection Matrix

Use this matrix to select tests based on the actual change.

| Changed area                                                         | Minimum relevant validation                                                                                  |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Markdown, README, architecture documentation                         | Review changed content; run Markdown/link checks if configured                                               |
| Comments or formatting without behavior changes                      | No application tests; run the relevant formatter if needed                                                   |
| Shared types, schemas, or API contracts                              | Shared package tests, typechecking, and affected API/frontend checks                                         |
| Domain or application logic                                          | Targeted unit tests for the affected use cases and rules                                                     |
| PostgreSQL repositories or transactions                              | Targeted repository tests and PostgreSQL integration tests                                                   |
| SQL schema or migrations                                             | Fresh-database migration tests, upgrade tests, and migration reapplication checks                            |
| Authentication, sessions, or authorization                           | API tests and relevant PostgreSQL/authentication integration tests                                           |
| React components or frontend workflows                               | Affected frontend tests, typechecking, and frontend build                                                    |
| API routes, middleware, or HTTP contracts                            | Affected API tests and contract/client checks                                                                |
| CSV parsing, normalization, or row validation                        | Targeted import tests and import integration tests                                                           |
| CSV staging, preview, or transactional application                   | Import integration tests using an isolated PostgreSQL database                                               |
| CSV upload or administrator UI workflow                              | `npm run test:e2e`, which creates isolated PostgreSQL 19 databases and runs the browser regressions          |
| Docker, Nginx, Compose, environment variables, or startup behavior   | Configuration validation and the relevant disposable container/browser smoke tests                           |
| Installer lifecycle, state detection, or management input validation | `npm run test:installer`, `npm run test:installer:lifecycle`, and targeted API installer/configuration tests |
| Migration-runner or database-account changes                         | Isolated PostgreSQL migration and same-account integration tests; verify container startup                   |
| Authentication UI or protected frontend navigation                   | Relevant browser workflow tests                                                                              |
| Dependencies, Node.js version, lockfile, or build configuration      | Clean installation, affected builds, broader validation, and dependency/security checks                      |
| Broad architectural refactoring                                      | Targeted checks at each milestone, followed by full validation                                               |

Apply dependency impact, not just file location. For example, a shared contract change may affect both the API and frontend even if only one package contains the modified source file.

When uncertain, inspect the workspace scripts and dependency graph. Do not invent test commands or assume a test covers functionality that it does not exercise.

## 2. Canonical Test Commands

Run commands from the repository root.

### 2.1 Full Validation

The principal repository-wide validation command is:

```bash
npm run test:all
```

`npm run test:all` also runs `npm run test:installer`, which exercises
installation-state detection, internal/external wizard selection, external URL
validation and PostgreSQL version/object checks, masked credentials, saved
database mode and connection configuration, refusal of incomplete or ambiguous
saved database settings, management-menu recovery after an action failure,
interactive URL/name/database defaults while keeping email/password required,
generated `.env` permissions, refusal to overwrite configuration, and
migration/bootstrap failure recovery using simulated Docker behavior. The API
management tests also verify that expected authorization failures stay concise
while unexpected database/runtime errors retain diagnostic stacks. Run
`npm run test:installer:lifecycle` separately for isolated Docker Compose and
PostgreSQL lifecycle coverage.

According to the current root scripts, this aggregates:

- TypeScript checks for `packages/shared`, `packages/backend`, `apps/api`, and
  `apps/web`.
- ESLint checks for those workspaces.
- Prettier checks for the configured source, configuration, and documentation
  files.
- Unit tests in `packages/shared`, `packages/backend`, `apps/api`, and `apps/web`.
- Production builds for the API and web application.

`npm run test:all` does not create or start PostgreSQL, run the opt-in
PostgreSQL integration suites, start API/Vite for Playwright, or install
Chromium. The database-backed test groups are skipped by the regular unit-test
run when their dedicated URL is absent; run `npm run test:e2e` separately for
the isolated database and browser regressions.

Run it at the end of a substantial implementation task, before final delivery, or at a completed milestone where repository-wide compatibility needs to be verified.

**Do not automatically follow it with `npm run typecheck`, `npm test`, and `npm run build`.** Those operations are already included in the aggregate command. Run them individually only when targeted diagnostics or a specific development task requires them.

Inspect the root and workspace `package.json` scripts before selecting individual commands.

### 2.2 Targeted Tests

Prefer executing a specific test file or affected workspace during development.

For example, the academic-load integration test can be run with:

```bash
npm run test --workspace @cntxt/backend -- tests/academic-loads.test.ts
```

The API workspace tests can be selected with:

```bash
npm run test --workspace @cntxt/api
```

Use the most specific test-file or test-name filter supported by the actual test runner.

Do not run an entire workspace unnecessarily when one test file is sufficient.

### 2.3 Optional Integration Suites

Some PostgreSQL integration suites are intentionally opt-in.

They execute only when their required environment variables are supplied.

Do not configure optional integration-test URLs globally in the normal development environment. Supply them only when deliberately running the corresponding integration suite.

A test that was skipped because its database was not configured must be reported as skipped, not passed.

Keep integration-test database URLs separate from development and production connection strings. Use synthetic data and dedicated test databases.
The `scripts/test-integration.sh` runner treats Node.js deprecation warnings as errors so PostgreSQL client concurrency regressions fail the integration test.

The installer lifecycle suite builds isolated project copies in a temporary
directory and uses uniquely named Compose projects, Docker volumes, a private
test network, and synthetic PostgreSQL databases. It exercises failed
migration/bootstrap recovery, repeated upgrades, data/configuration/volume
preservation, internal/external database selection, masked interactive external
credentials, saved Compose/database configuration across later commands,
external PostgreSQL connectivity and version checks, and refusal to initialize
a non-empty external database. Its cleanup removes only the resources it
created. It is included in CI but is separate from
`npm run test:all`.

### 2.4 Avoid Redundant Execution

Do not:

- Re-run `npm run test:all` without intervening source changes when it has already passed for the same milestone.
- Run the complete test suite after documentation-only changes.
- Do not redundantly run `npm test`, `npm run typecheck`, or `npm run build` immediately after `npm run test:all` without a specific diagnostic reason.
- Re-run successful unrelated test suites after a localized correction.
- Run two database integration suites concurrently against the same database unless their isolation has been established.
- Rebuild or recreate a disposable Docker stack when the change does not require container-level validation.
- Repeat an acceptance workflow that already passed when no relevant code or environment configuration has changed.

Use the test output from the current implementation state. Do not treat results from an earlier source revision as validation of later changes.

## 3. Test Environment Isolation

All automated tests must use synthetic data and isolated test infrastructure.

Never use:

- The institutional development database.
- Production databases.
- Moodle's database or database role.
- Real student or teacher personal information.
- The normal application Compose database for destructive integration tests.

Use one database account and one URL per isolated test database. Never reuse
the application, staging, or production `DATABASE_URL` for destructive tests.

When a test requires database initialization or cleanup, ensure it can affect only its explicitly designated test database.

The local browser-test runner creates a fresh, isolated PostgreSQL environment
and removes its test container and temporary database storage after the run.
It must never connect to or alter operational data.

## 4. Local PostgreSQL and Browser Acceptance

`npm run test:e2e` follows the isolated PostgreSQL and fixture setup used by
CI. It builds the repository's PostgreSQL 19 image, starts one local
PostgreSQL container on a dynamically assigned loopback port, and creates
separate fresh databases for academic-import integration, authentication
integration, and browser acceptance. Passwords and the Better Auth secret are
generated for that run and are not printed.

The runner applies Better Auth migrations before application SQL migrations
in each database, then runs the academic-import and API
authentication/authorization PostgreSQL suites, prepares synthetic browser
fixtures, starts the API and Vite, and runs all three Playwright workflows. It
installs Chromium if needed.
The CSV browser test previews the downloadable example and an alternate
synthetic fixture and never clicks **Confirmar aplicación**; each fixture
retains the 60-second timeout.

The runner requires Node.js 26.x, installed npm dependencies, the
Docker CLI/daemon, `curl`, and free local ports 3000 and 5173 by default. Set
`CNTXT_E2E_API_PORT` and/or `CNTXT_E2E_WEB_PORT` to use alternate free ports
when the defaults are occupied. It binds PostgreSQL and the API to loopback;
Vite uses the selected web port. Docker
access may be direct or
authorized non-interactive `sudo -n`; the script never prompts for a password.
It does not require Docker Compose, `.env.docker-test`, a named test volume,
or manual database/admin setup.

`Dockerfile.postgres` declares a data volume, but this runner uses only the
container's anonymous volume. The exit and signal cleanup removes the exact
container with its temporary volume, along with the temporary image tag,
Playwright results, and logs. No named or retained database or branding volume
is created or modified. Successful completion and ordinary
failures/interruption both invoke cleanup.
Do not use the test server for operational data.

Run the complete isolated regression set with:

```bash
npm run test:e2e
```

Additional Playwright CLI options can be passed after `--`. These options
filter browser specs only; the database-backed integration suites still run:

```bash
npm run test:e2e -- --grep "project draft"
```

The current browser suite contains three workflows:

- `project-draft.spec.ts` checks project draft recovery, including a delayed
  initial draft-list response arriving after a successful save.
- `import-preview.spec.ts` checks academic CSV preview and does not apply the
  import.
- `team-evaluation.spec.ts` checks student team/submission, retention of
  unsaved drafts across project refreshes, failed-save recovery, route/history
  behavior, protected and unknown routes, teacher evaluation, results,
  responsive layout, and WCAG 2.1 A/AA accessibility rules with axe-core.

These browser tests require PostgreSQL, an API process, Vite, Better Auth's
test configuration, and synthetic accounts/academic fixtures. CI and the
local runner use a dedicated PostgreSQL 19 `cntxt_csv_e2e_test` database and
seed the same teacher, student/team, and admin fixtures. Browser tests and
cleanup must not affect development or deployment databases or institutional
data.

### 4.3 Existing Automated Coverage

Current automated tests use synthetic data. Coverage includes:

- Shared validation rules and contracts.
- Role-capability resolution, administrator-only role configuration, and denied student/team access without the required permission.
- Additive schema constraints for manual student links, team membership, submission length limits, rubric bounds, and publication state.
- Team-submission length validation, required evaluation scores before publication, and rejection of team changes after publication.
- Repeated IRA labels under different ERA parents.
- First-occurrence student/teacher identity, supplemental course aliases by program, and unassigned groups with ambiguous teachers.
- Expected constraints in versioned database migrations.
- Identity-link authorization and denial of email-only access.
- PostgreSQL-backed draft-list authorization, including competing teacher email matches, unassigned groups, and unlinked accounts.
- CSV header/delimiter parsing, staged import validation, transactional application, idempotence, preview fingerprints, local overrides, and explicit enrollment cancellation.

Passing these tests does not establish that a deployed Node API, PostgreSQL schema, institutional data import, or authentication flow is working correctly.

## 5. PostgreSQL Integration Testing

PostgreSQL 19 is the required baseline for development, CI, and deployment.
The standard Compose service and CI PostgreSQL service build the same
hardened image using the official `postgres:19.0-alpine3.24` image, pinned to
its verified manifest digest, as a build stage. `Dockerfile.postgres` pins the
available security-fixed Alpine package revisions, uses Alpine's `su-exec` for
the official entrypoint's user-switch operation, and copies the updated
filesystem into a clean final stage so the replaced Go `gosu` binary is not
retained in scanned image layers. CI scans this same derived image without
changing the HIGH/CRITICAL threshold.
PostgreSQL 19 stores its data below `/var/lib/postgresql/19/docker`; Compose
mounts the named CNTXT volume at `/var/lib/postgresql`. Test the current code
against a fresh PostgreSQL 19 database, not an earlier major-version data
directory.

The Node API and its migration commands use the same PostgreSQL `DATABASE_URL`.

The database account owns the isolated test database and can create and alter its CNTXT schema.

CNTXT stores its data in the `cntxt` schema.

The development database contains imported institutional data, including catalogs, groups, students, enrollments, and curricula. These records are not substitutes for isolated test fixtures.

The opt-in academic-load integration suite uses
`CNTXT_IMPORT_TEST_DATABASE_URL` for migration and runtime connections. It
must target a dedicated PostgreSQL database with `test` in its name; the suite
rejects URLs matching `DATABASE_URL` or `AUTH_TEST_DATABASE_URL`. This suite
does not require `AUTH_TEST_DATABASE_URL`.

It applies schema migrations only in that isolated database and uses synthetic, test-prefixed identifiers.

Once `CNTXT_IMPORT_TEST_DATABASE_URL` points to the dedicated database, run:

```bash
npm run test:integration
```

The academic-import service tests use controlled application-owned port fakes
to verify authorization, hash and row-limit checks, stream progress, domain
planning/conflict policy sequencing, preview refresh, pagination, deletion
eligibility, explicit confirmation, expiry, and propagation of stale-preview
errors. The PostgreSQL integration suite exercises the same service against
the focused adapter, including COPY staging, database-discovered conflicts,
fingerprints, refresh, audit attribution, and transactional application.

The integration runner sets `DATABASE_POOL_MAX=1` to verify import preparation,
concurrent imports, and interrupted-import recovery without relying on an
application-pool connection for advisory leases. PostgreSQL integration
processes run with `NODE_OPTIONS=--throw-deprecation`, including API integration
tests in the local browser runner and CI.

The integration runner sets `DATABASE_POOL_MAX=1` to verify import preparation,
concurrent imports, and interrupted-import recovery without relying on an
application-pool connection for advisory leases. PostgreSQL integration
processes run with `NODE_OPTIONS=--throw-deprecation`, including API integration
tests in the local browser runner and CI.

CI checks the server major version before running the migration and
authentication/integration checks. Its isolated databases are initialized
fresh on PostgreSQL 19; application SQL migrations and Better Auth schema
setup are then exercised against that server. PostgreSQL 19 [release notes](https://www.postgresql.org/docs/19/release-19.html)
change locale-aware character classification in full-text search and
`pg_trgm`, and change `fuzzystrmatch` behavior. CNTXT currently installs or
uses none of `pg_trgm`, `fuzzystrmatch`, or full-text search indexes or
`tsvector` values, so those upgrade/reindex compatibility notes do not apply
to its fresh database. CNTXT does not automatically migrate existing
PostgreSQL data directories between major versions.

Do not point import integration tests at the development, staging, or production database.

The import suite never runs as part of a normal installation or
`npm run test:all`; it is opt-in only.

### GitHub Actions CI

The workflow in `.github/workflows/ci.yml` selects Node.js from `.nvmrc`, installs
dependencies with `npm ci`, runs `npm audit --audit-level=moderate`, and
executes `npm run test:all`. It separately builds and validates the
PostgreSQL 19 image and its volume-version guard, starts an isolated PostgreSQL
19 service, and verifies its major version. It creates separate import,
authentication, and browser-test databases; runs the PostgreSQL import and
authentication/authorization integration suites with their respective test
URLs; prepares synthetic fixtures; installs Chromium; then starts the API
and Vite and runs all three Playwright specs. Finally, CI builds the API, web,
and PostgreSQL images and scans them for unfixed HIGH/CRITICAL vulnerabilities.

The regular `test:all` step does not run the PostgreSQL or browser suites; CI
runs those in later, dedicated steps. A skipped opt-in test in `test:all` is
not evidence that its later database or browser test passed.

The following integration tests should use an isolated PostgreSQL test environment:

- **Migrations:** verify migration ordering, checksums, schema changes, and behavior when migrations are reapplied.
- **Repositories:** test reads, writes, foreign keys, uniqueness constraints, and expected behavior when referenced records are missing.
- **Project persistence:** verify transactional saves, rollback on failure, and concurrent-update detection using project versions.
- **Domain validation:** test enrollments, teams, catalogs, IRAs, and integrations.
- **Authorization:** verify that a teacher can access permitted groups but cannot access groups assigned to other teachers.
- **Academic loads:** the opt-in suite verifies staged application, repeated-import idempotence, explicit cancellation, absent-enrollment retention, local corrections, and result summaries.

Database integration tests should use a dedicated test database or isolated schema with synthetic fixtures. They must not modify institutional records or production data.

## 6. Institutional CSV Testing

The admin CSV workflow validates the exact 27-column institutional file contract.
The two committed CSV fixtures contain one synthetic enrollment each and do not contain institutional records.

The parser exposes only the academic allowlist: student and teacher identifications, internal course code, names, institutional email, program, department, and the required academic fields.

Personal email, telephone, cellphone, residential address, and personal teacher email are excluded before records reach the import pipeline.

A successful `/health` response confirms database connectivity but does not establish that synchronization works.

Import tests should verify:

1. CSV headers and required columns are validated.
2. `Identificacion` / `IdentificacionDocente` remain text; the first valid row per ID supplies that entity's personal fields, while repeated rows still contribute academic records. Personal contact columns never enter staging.
3. Courses are keyed by `CodigoInterno`; aliases and their program/department labels are staged independently and can vary without rejecting the course. Groups use internal code plus group number as their identity, and enrollment rows include their own period.
4. A row-level error rejects only that row. Multiple periods are allowed; a missing period rejects only the affected row. Conflicting valid teacher IDs leave the group unassigned with a warning, without rejecting its enrollments. Identical enrollment duplicates are consolidated; conflicting statuses reject only that enrollment.
5. Only `matriculada` and `cancelada` are accepted. An explicit cancellation marks that enrollment inactive; omission from a later file does not delete or cancel it. Groups omitted by the file are not deactivated.
6. Staging and preview do not write academic entities. If at least one row is accepted, administrators may apply the accepted rows; rejected rows remain excluded and are reported. Application is transactional and stale previews are rejected.
7. Incoming non-empty source values update canonical source columns. Existing local overrides remain the effective value and are listed as preview discrepancies. Blank optional source values do not erase existing values. Project- or draft-referenced group identities cannot be changed by an import; database queries return conflict facts and domain policies reject the affected groups and enrollments.
8. The summary distinguishes created, updated, unchanged, and rejected entities, explicit cancellations, warnings, override discrepancies, and active enrollments absent from the source file.
9. Synthetic performance coverage normalizes 54,969 representative rows in under two minutes. This measures the in-memory planning stage, not database staging, end-to-end import latency, or actual institutional data. Use an isolated `CNTXT_IMPORT_TEST_DATABASE_URL` for PostgreSQL performance measurements.

## 7. Authentication and Authorization Testing

The Node API uses Better Auth Google redirect OAuth and PostgreSQL-backed sessions.

Tests should cover:

- Verified institutional identities and rejection of unverified addresses or domain lookalikes.
- Session persistence, expiry, and sign-out revocation.
- Better Auth cookie requests with credentials and requests without a valid session.
- Access to groups only after an explicit Better Auth user/provider identity link exists.
- An institutional email match with no identity link is denied.
- Attempts to access another teacher's groups or projects.
- Authorization behavior when a group has no valid teacher assignment or its local assignment override is removed.

Local PostgreSQL validation has exercised session persistence, expiry, and revocation.

End-to-end Google OAuth still requires a configured client secret and the authorized callback URI `http://localhost:3000/api/auth/callback/google` (or the corresponding deployed API URL).

If the external provider is unavailable, report that limitation separately from local test results.

The Express/PostgreSQL integration test is opt-in.

A test operator must create an isolated PostgreSQL database named with a `test` suffix (for example, `cntxt_test`) and ensure the test account owns it.

Configure only `AUTH_TEST_DATABASE_URL`; it must be separate from `DATABASE_URL`.

Fixture setup applies the application and Better Auth schemas, and API tests connect using that same URL:

```bash
export AUTH_TEST_DATABASE_URL=postgresql://cntxt:test-only-password@localhost:5432/cntxt_test

npm run db:setup-test -w @cntxt/api
npm run test -w @cntxt/api
```

Use a test-only password and URL-encode reserved characters. The setup command does not create the database; it only migrates and seeds the explicitly named test database.

The PostgreSQL API integration tests use synthetic fixtures and cover Better Auth email sign-in with public sign-up disabled, session persistence/expiry/revocation, teacher-scoped groups/projects, and shared curriculum/integration-course reads through the same account used for migrations. They also exercise administrator access, role-permission persistence, student identity-link conflict/unlink behavior and audit attribution, plus server-settings persistence and OAuth secret encryption/clearing against PostgreSQL 19.

The regular test command skips PostgreSQL-dependent test groups when `AUTH_TEST_DATABASE_URL` is unset; run the documented setup and test commands to execute them.

Never point either test URL at production or the imported development database.

Test fixtures use `AUTH_TEST_PERIOD_ID` and `AUTH_TEST_OPERATIONAL_PERIOD_ID` when set; otherwise both default to `CNTXT-TEST-2026`, independent of institutional period variables in `.env`.

For an empty test installation, use the one-time `admin:bootstrap` CLI with a temporary password. It derives the initial allowed email domain from the bootstrap administrator's email; no `GOOGLE_ALLOWED_DOMAINS` setting is required.

Then configure OAuth from the admin panel; domain and secret changes are adopted by new API requests without restart.

For teacher accounts, `auth:provision` still requires an active teacher row, and an administrator must explicitly link the verified Better Auth account to that teacher.

Do not infer or create teacher links from email equality.

Use `admin:access` only to grant or revoke additional verified administrators.

## 8. Manual Testing: Project Drafts

Project drafts are part of the Node application.

Automated tests cover their persistence; the following manual acceptance checks can be run in a non-production installation.

Once available in an isolated test environment, verify the following workflow:

1. Sign in with a test institutional account and open a group assigned to that account.
2. Complete only part of the project form, leaving required questions unanswered, and select **Save draft**.
3. Confirm that the draft is saved without requiring all submission fields to be completed.
4. Return to the main page and verify that the project appears with the **Draft** status.
5. Reopen the draft and confirm that the previously saved answers are restored.
6. Complete the required information, provide the applicable authorization, and submit the project.
7. Confirm that the project is no longer listed as a draft and is recorded as submitted.

Also verify that failed saves do not silently discard previously saved answers and that concurrent modifications are handled according to the project's version checks.

### 8.1 Authorization and Student Data

Use synthetic student records for tests involving missing or withheld authorization.

Verify that draft answers can be preserved without persisting student identifications or team assignments when the applicable authorization has not been provided.

No real personal student data should be used in test fixtures, logs, or snapshots.

### 8.2 Student team submissions

Use the isolated E2E student account and synthetic projects to verify:

1. Open **Equipos y entrega**, edit the title and conclusions for project A,
   and leave them unsaved.
2. Select a team for project B, then return to project A and verify both fields
   are unchanged.
3. Confirm the pending-changes message is visible. Attempt to change sections
   and verify the confirmation can be cancelled without losing the draft.
4. Simulate or perform a failed save and verify the title and conclusions
   remain available for correction or retry.
5. At desktop and mobile widths, verify the team controls and submission form
   fit the viewport and remain keyboard-operable.

## 9. Test Data and Privacy

Tests should use synthetic identities, student records, groups, and projects.

Avoid logging:

- Google access or identity tokens.
- Authentication cookies or credentials.
- Personal student information.
- Full database connection strings.
- Secret values or private service-account credentials.

Test failures should retain enough technical context to diagnose schema, transaction, validation, and authorization problems without exposing sensitive data.

## 10. Interpreting Results

A complete test report should distinguish among:

- **Automated tests:** results from `npm test`.
- **Static validation:** TypeScript checks and build results.
- **Database integration tests:** actual PostgreSQL behavior.
- **External integration tests:** Google OAuth.
- **Deployment checks:** Node API, PostgreSQL, web proxy, and tunnel routing.
- **Manual acceptance tests:** user workflows, including drafts and project submission.

A passing local test suite alone does not establish that a deployed environment is healthy.

Deployment verification must also confirm database schema compatibility, required academic imports or migration-only seed data, correct institutional email data, and the expected authentication and authorization behavior.

See [Deployment](docs/operations/deployment.md) for target-environment setup and operational validation procedures.
