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

| Changed area                                                       | Minimum relevant validation                                                                        |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| Markdown, README, architecture documentation                       | Review changed content; run Markdown/link checks if configured                                     |
| Comments or formatting without behavior changes                    | No application tests; run the relevant formatter if needed                                         |
| Shared types, schemas, or API contracts                            | Shared package tests, typechecking, and affected API/frontend checks                               |
| Domain or application logic                                        | Targeted unit tests for the affected use cases and rules                                           |
| PostgreSQL repositories or transactions                            | Targeted repository tests and PostgreSQL integration tests                                         |
| SQL schema or migrations                                           | Fresh-database migration tests, upgrade tests, and migration reapplication checks                  |
| Authentication, sessions, or authorization                         | API tests and relevant PostgreSQL/authentication integration tests                                 |
| React components or frontend workflows                             | Affected frontend tests, typechecking, and frontend build                                          |
| API routes, middleware, or HTTP contracts                          | Affected API tests and contract/client checks                                                      |
| CSV parsing, normalization, or row validation                      | Targeted import tests and import integration tests                                                 |
| CSV staging, preview, or transactional application                 | Import integration tests using an isolated PostgreSQL database                                     |
| CSV upload or administrator UI workflow                            | The documented disposable Docker CSV browser acceptance procedure and relevant automated E2E tests |
| Docker, Nginx, Compose, environment variables, or startup behavior | Configuration validation and the relevant disposable container/browser smoke tests                 |
| Migration-runner or database-account changes                       | Isolated PostgreSQL migration and same-account integration tests; verify container startup         |
| Authentication UI or protected frontend navigation                 | Relevant browser workflow tests                                                                    |
| Dependencies, Node.js version, lockfile, or build configuration    | Clean installation, affected builds, broader validation, and dependency/security checks            |
| Broad architectural refactoring                                    | Targeted checks at each milestone, followed by full validation                                     |

Apply dependency impact, not just file location. For example, a shared contract change may affect both the API and frontend even if only one package contains the modified source file.

When uncertain, inspect the workspace scripts and dependency graph. Do not invent test commands or assume a test covers functionality that it does not exercise.

## 2. Canonical Test Commands

Run commands from the repository root.

### 2.1 Full Validation

The principal repository-wide validation command is:

```bash
npm run test:all
```

According to the current root scripts, this aggregates:

- TypeScript checks for `packages/shared`, `packages/backend`, `apps/api`, and
  `apps/web`.
- ESLint checks for those workspaces.
- Prettier checks for the configured source, configuration, and documentation
  files.
- Unit tests in `packages/shared`, `packages/backend`, and `apps/api`.
- Production builds for the API and web application.

`npm run test:all` does not create or start PostgreSQL, run the opt-in
PostgreSQL integration suites, start API/Vite for Playwright, install
Chromium, or run the protected Docker CSV browser acceptance workflow. The
database-backed test groups are skipped by the regular unit-test run when
their dedicated URL is absent; the integration and browser procedures below
must be run separately.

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

The disposable Docker CSV workflow and other browser-test environments must remain isolated from one another and from operational data.

## 4. Disposable Docker CSV Test

All protected CSV acceptance checks run against the graphical browser UI backed by the isolated Compose project `cntxt-csv-test`, configured by the local, ignored `.env.docker-test` file. Create it from `.env.example` with `cp .env.example .env.docker-test`, then set a disposable database password in both `POSTGRES_PASSWORD` and `DATABASE_URL`, a random `BETTER_AUTH_SECRET`, an `AUTH_BOOTSTRAP_PASSWORD` for the synthetic test administrator, and the test ports `PORT=13001` and `WEB_PORT=18081`. Never reuse production credentials or commit `.env.docker-test`.

Compose image builds require Docker Compose v2 with the Buildx/BuildKit plugin;
the Dockerfiles use BuildKit npm-cache mounts. Do not fall back to a different
build mechanism or test project when BuildKit is unavailable.

Its web URL is `http://localhost:18081`; its API health URL is `http://localhost:13001/health`.

Never use the normal Compose stack or an institutional database for these tests.

### 4.1 Agent-Owned CSV Acceptance Workflow

CSV acceptance is the agent's responsibility; do not ask the user to run commands, open URLs, inspect logs, provision users, or verify results.

Do not substitute a direct API call, another port, another Compose project, or another database for the protected browser acceptance test.

1. Start every run with:

   ```bash
   bash scripts/docker-test-stack.sh up
   ```

   This checks for active API database work, closes the prior idle test stack without deleting its volume, rebuilds the latest workspace changes, force-recreates the same project, runs the one-shot migration service before the API, and bootstraps the fixture admin if missing.

2. Confirm the web UI and API health are available, then use the integrated browser to sign in as `test-admin@example.test`. The password comes from `.env.docker-test`; never print it or ask the user to sign in.

3. Upload `EstudiantesMatriculados-Hoja1.csv` and `EstudiantesMatriculados.csv` from the repository root through the admin UI, one at a time. Inspect the preview and never click **Confirmar aplicación**.

4. Allow at most 60 seconds per file. If it is still `parsing`, record a timeout and the visible progress, do not start the next upload, and stop the test stack. Do not wait indefinitely or report the import as passed.

5. Always close the stack after each test, including failure or timeout:

   ```bash
   bash scripts/docker-test-stack.sh down
   ```

`down` removes only containers and networks; it preserves the dedicated
`cntxt-csv-test-postgres19` database volume and branding volume. The existing
default-project database volume is not mounted or modified by this workflow.
On the next `up`, any `parsing` imports left by the previous shutdown are
marked failed as interrupted.

The `cntxt` database and its single owner account are initialized automatically on a fresh test volume. The one-shot migration service must complete before the API server starts, and the admin is bootstrapped automatically if absent. No manual database/admin setup is part of a test run.

The stack script uses direct Docker access or authorized `sudo -n`; it never opens an interactive privilege prompt. The host must grant the agent Docker access once through rootless Docker, docker-group membership, or authorized non-interactive sudo.

Do not ask the user to run repeated sudo commands or provide a password.

If neither access path is available, state the exact host permission blocker and stop; do not silently substitute another test route.

Use:

```bash
bash scripts/docker-test-stack.sh reset
```

only when a clean test database is required.

This explicitly deletes and recreates only the dedicated
`cntxt-csv-test-postgres19` database volume configured by
`docker-compose.csv-test.yml` for the pinned `cntxt-csv-test` project.

The script pins both Compose files and the project so a host `COMPOSE_FILE`
override cannot redirect the reset to another database.

It does not touch `cntxt-first-install-test`, `cntxt-integrated-test-postgres-v1`, or the normal Compose project.

Do not use this environment for operational data.

The legacy `npm run docker:test:reset` delegates to this same guarded reset workflow.

### 4.2 Protected CSV Acceptance Versus Automated E2E Testing

The protected CSV acceptance procedure above is intentionally preview-only. It must never click **Confirmar aplicación**.

Playwright E2E tests run against their own isolated environment, dedicated
synthetic PostgreSQL database, and Better Auth fixtures. They do not reuse the
protected `cntxt-csv-test` database.

The current browser suite contains three workflows:

- `project-draft.spec.ts` checks project draft recovery.
- `import-preview.spec.ts` checks academic CSV preview and does not apply the
  import.
- `team-evaluation.spec.ts` checks student team/submission, teacher evaluation,
  and results workflows.

These browser tests require PostgreSQL, an API process, Vite, the Better Auth
test configuration and synthetic accounts/academic fixtures. CI installs
Playwright's Chromium browser and runs all three against the dedicated
PostgreSQL 19 `cntxt_csv_e2e_test` database. It seeds a synthetic teacher,
student/team, and admin and uses the two repository CSV fixtures for preview;
the CSV test checks preview status and row counts and never clicks
**Confirmar aplicación**. Browser tests and their cleanup must never affect
the development database, normal Compose database, institutional data, or
protected CSV acceptance volume.

To run the project-draft and CSV-preview tests locally, provision a dedicated
PostgreSQL 19 test database. Set `AUTH_TEST_DATABASE_URL` to that database for
`npm run db:setup-test -w @cntxt/api`; set `DATABASE_URL` to the same isolated
database for administrator bootstrap and the API process. Bootstrap a
synthetic administrator using a process-only `AUTH_BOOTSTRAP_PASSWORD`:

```bash
npm run admin:bootstrap -w @cntxt/api -- test-admin@example.test "CNTXT E2E Administrator"
```

Start API and Vite using the same database, origin, periods, and Better Auth
settings. Install Chromium with `npx playwright install chromium`, then select
the desired specs:

```bash
CNTXT_TEST_WEB_URL=http://localhost:5173 \
CNTXT_TEST_TEACHER_EMAIL=docente.alpha@example.test \
CNTXT_TEST_TEACHER_PASSWORD=cntxt-local-2026 \
CNTXT_TEST_ADMIN_EMAIL=test-admin@example.test \
CNTXT_TEST_ADMIN_PASSWORD="$AUTH_BOOTSTRAP_PASSWORD" \
npm run test:e2e --workspace @cntxt/web -- project-draft.spec.ts import-preview.spec.ts
```

The team/evaluation/results spec also requires the synthetic student link and
team fixtures used by CI. Do not run it against a normal or institutional
database.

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
- CSV header/delimiter parsing, staged import validation, transactional application, idempotence, preview fingerprints, local overrides, and explicit enrollment cancellation.

Passing these tests does not establish that a deployed Node API, PostgreSQL schema, institutional data import, or authentication flow is working correctly.

## 5. PostgreSQL Integration Testing

PostgreSQL 19 is the required baseline for development, CI, and deployment.
The standard Compose service and CI PostgreSQL service build the same
hardened image from the official `postgres:19.0-alpine3.24` image, pinned to
its verified manifest digest. `Dockerfile.postgres` pins the available
security-fixed Alpine package revisions and uses Alpine's `su-exec` for the
official entrypoint's user-switch operation instead of its embedded Go
`gosu` binary. CI scans this same derived image without changing the
HIGH/CRITICAL threshold.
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

The workflow in `.github/workflows/ci.yml` uses Node.js 26, installs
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

For an empty test installation, use the one-time `admin:bootstrap` CLI with a temporary password and an email in the initial `GOOGLE_ALLOWED_DOMAINS`.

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

See [DEPLOYMENT.md](DEPLOYMENT.md) for target-environment setup and operational validation procedures.
