# CNTXT — Testing

## Test Commands

Run the following commands from the repository root:

```bash
npm run test:all
npm run typecheck
npm test
npm run build
```

`npm run test:all` aggregates typechecking, the unit and opt-in integration test suites, and production builds. It does not create or start test infrastructure. PostgreSQL integration tests remain opt-in and must use the isolated `cntxt_test` database with distinct migration and runtime roles.

## Disposable Docker CSV Test

All CSV acceptance checks run against the graphical browser UI backed by the isolated Compose project `cntxt-csv-test`, configured by `.env.docker-test`. Its web URL is `http://localhost:18081`; its API health URL is `http://localhost:13001/health`. Never use the normal Compose stack or an institutional database for these tests.

### Agent-Owned CSV Acceptance Workflow

CSV acceptance is the agent's responsibility; do not ask the user to run commands, open URLs, inspect logs, provision users, or verify results. Do not substitute a direct API call, another port, another Compose project, or another database for the browser acceptance test.

1. Start every run with `bash scripts/docker-test-stack.sh up`. This checks for active API database work, closes the prior idle test stack without deleting its volume, rebuilds the latest workspace changes, force-recreates the same project, applies migrations through the API startup command, and bootstraps the fixture admin if missing.
2. Confirm the web UI and API health are available, then use the integrated browser to sign in as `test-admin@example.test`. The password comes from `.env.docker-test`; never print it or ask the user to sign in.
3. Upload `EstudiantesMatriculados-Hoja1.csv` and `EstudiantesMatriculados.csv` from the repository root through the admin UI, one at a time. Inspect the preview and never click **Confirmar aplicación**.
4. Allow at most 60 seconds per file. If it is still `parsing`, record a timeout and the visible progress, do not start the next upload, and stop the test stack. Do not wait indefinitely or report the import as passed.
5. Always close the stack after each test, including failure or timeout:

   ```bash
   bash scripts/docker-test-stack.sh down
   ```

`down` removes only containers and networks; it preserves the `cntxt-csv-test` database volume. On the next `up`, any `parsing` imports left by the previous shutdown are marked failed as interrupted. PostgreSQL roles are initialized automatically, migrations run before the API server starts, and the admin is bootstrapped automatically if absent. No manual database/admin setup is part of a test run.

The stack script uses direct Docker access or authorized `sudo -n`; it never opens an interactive privilege prompt. The host must grant the agent Docker access once through rootless Docker, docker-group membership, or authorized non-interactive sudo. Do not ask the user to run repeated sudo commands or provide a password. If neither access path is available, state the exact host permission blocker and stop; do not silently substitute another test route.

Use `bash scripts/docker-test-stack.sh reset` only when a clean test database is required. This explicitly deletes the database volume for the pinned `docker-compose.yml` / `cntxt-csv-test` project and recreates it. The script pins both the Compose file and project so a host `COMPOSE_FILE` override cannot redirect the reset to another database. It does not touch `cntxt-first-install-test`, `cntxt-integrated-test-postgres-v1`, or the normal Compose project. Do not use this environment for operational data. The legacy `npm run docker:test:reset` delegates to this same guarded reset workflow.

Current automated tests use synthetic data. Coverage includes:

- Shared validation rules and contracts.
- Repeated IRA labels under different ERA parents.
- First-occurrence student/teacher identity, supplemental course aliases by program, and unassigned groups with ambiguous teachers.
- Expected constraints in versioned database migrations.
- Identity-link authorization and denial of email-only access.
- CSV header/delimiter parsing, staged import validation, transactional application, idempotence, preview fingerprints, local overrides, and explicit enrollment cancellation.

Passing these tests does not establish that a deployed Node API, PostgreSQL schema, institutional data import, or authentication flow is working correctly.

## PostgreSQL Integration Testing

The Node API uses PostgreSQL through `DATABASE_URL` with the restricted runtime role. Migration setup uses `MIGRATION_DATABASE_URL` with the dedicated schema owner. CNTXT stores its data in the `cntxt` schema.

The development database contains imported institutional data, including catalogs, groups, students, enrollments, and curricula. These records are not substitutes for isolated test fixtures.

The opt-in academic-load integration suite uses `CNTXT_IMPORT_TEST_DATABASE_URL` for the runtime role and `CNTXT_IMPORT_TEST_MIGRATION_DATABASE_URL` for a distinct migration role. Both must target the same dedicated PostgreSQL database with `test` in its name; the suite rejects URLs matching `DATABASE_URL` or `AUTH_TEST_DATABASE_URL`. It applies schema migrations only in that isolated database and uses synthetic, test-prefixed identifiers. Once both URLs are configured, run:

```bash
npm run test --workspace @cntxt/backend -- tests/academic-loads.test.ts
```

Do not point import integration tests at the development, staging, or production database. The suite never runs as part of a normal installation or `npm run test:all`; it is opt-in only.

The following integration tests should use an isolated PostgreSQL test environment:

- **Migrations:** verify migration ordering, checksums, schema changes, and behavior when migrations are reapplied.
- **Repositories:** test reads, writes, foreign keys, uniqueness constraints, and expected behavior when referenced records are missing.
- **Project persistence:** verify transactional saves, rollback on failure, and concurrent-update detection using project versions.
- **Domain validation:** test enrollments, teams, catalogs, IRAs, and integrations.
- **Authorization:** verify that a teacher can access permitted groups but cannot access groups assigned to other teachers.
- **Academic loads:** the opt-in suite verifies staged application, repeated-import idempotence, explicit cancellation, absent-enrollment retention, local corrections, and result summaries.

Database integration tests should use a dedicated test database or isolated schema with synthetic fixtures. They must not modify institutional records or production data.

## Institutional CSV Testing

The admin CSV workflow validates the exact 27-column institutional file contract. The parser exposes only the academic allowlist: student and teacher identifications, internal course code, names, institutional email, program, department, and the required academic fields. Personal email, telephone, cellphone, residential address, and personal teacher email are excluded before records reach the import pipeline.

A successful `/health` response confirms database connectivity but does not establish that synchronization works.

Import tests should verify:

1. CSV headers and required columns are validated.
2. `Identificacion`/`IdentificacionDocente` remain text; the first valid row per ID supplies that entity's personal fields, while repeated rows still contribute academic records. Personal contact columns never enter staging.
3. Courses are keyed by `CodigoInterno`; aliases and their program/department labels are staged independently and can vary without rejecting the course. Groups use internal code plus group number as their identity, and enrollment rows include their own period.
4. A row-level error rejects only that row. Multiple periods are allowed; a missing period rejects only the affected row. Conflicting valid teacher IDs leave the group unassigned with a warning, without rejecting its enrollments. Identical enrollment duplicates are consolidated; conflicting statuses reject only that enrollment.
5. Only `matriculada` and `cancelada` are accepted. An explicit cancellation marks that enrollment inactive; omission from a later file does not delete or cancel it. Groups omitted by the file are not deactivated.
6. Staging and preview do not write academic entities. If at least one row is accepted, administrators may apply the accepted rows; rejected rows remain excluded and are reported. Application is transactional and stale previews are rejected.
7. Incoming non-empty source values update canonical source columns. Existing local overrides remain the effective value and are listed as preview discrepancies. Blank optional source values do not erase existing values. Project- or draft-referenced group identities cannot be changed by an import.
8. The summary distinguishes created, updated, unchanged, and rejected entities, explicit cancellations, warnings, override discrepancies, and active enrollments absent from the source file.
9. Synthetic performance coverage normalizes 54,969 representative rows in under two minutes. This measures the in-memory planning stage, not database staging, end-to-end import latency, or actual institutional data. Use an isolated `CNTXT_IMPORT_TEST_DATABASE_URL` for PostgreSQL performance measurements.

## Authentication and Authorization Testing

The Node API uses Better Auth Google redirect OAuth and PostgreSQL-backed sessions.

Tests should cover:

- Verified institutional identities and rejection of unverified addresses or domain lookalikes.
- Session persistence, expiry, and sign-out revocation.
- Better Auth cookie requests with credentials and requests without a valid session.
- Access to groups only after an explicit Better Auth user/provider identity link exists.
- An institutional email match with no identity link is denied.
- Attempts to access another teacher's groups or projects.
- Authorization behavior when a group has no valid teacher assignment or its local assignment override is removed.

Local PostgreSQL validation has exercised session persistence, expiry, and revocation. End-to-end Google OAuth still requires a configured client secret and the authorized callback URI `http://localhost:3000/api/auth/callback/google` (or the corresponding deployed API URL). If the external provider is unavailable, report that limitation separately from local test results.

The Express/PostgreSQL integration test is opt-in. A DBA must create an isolated PostgreSQL database named with a `test` suffix (for example, `cntxt_test`), owned by the migrator role, and grant the runtime role the same DML/default privileges used in CNTXT. Configure `AUTH_TEST_MIGRATION_DATABASE_URL` and `AUTH_TEST_DATABASE_URL` for the same test database using different roles; both must remain separate from `DATABASE_URL`. Fixture setup applies the app and Better Auth schemas using the migrator URL, then API tests connect with the runtime URL:

```bash
export AUTH_TEST_MIGRATION_DATABASE_URL=postgres://cntxt_migrator:MIGRATOR_HEX_PASSWORD@localhost:5432/cntxt_test
export AUTH_TEST_DATABASE_URL=postgres://cntxt_app:APP_HEX_PASSWORD@localhost:5432/cntxt_test
npm run db:setup-test -w @cntxt/api
npm run test -w @cntxt/api
```

Use separate strong passwords (hex is URL-safe). The setup command does not create a database or require `CREATEDB`; the DBA provisions the test database and role grants. The integration test uses synthetic fixtures and covers Better Auth email sign-in with public sign-up disabled, session persistence/expiry/revocation, teacher-scoped groups/projects, and shared curriculum/integration-course reads through the runtime role. The regular test command skips the database suite when `AUTH_TEST_DATABASE_URL` is unset. Never point either test URL at production or the imported development database.

Test fixtures use `AUTH_TEST_PERIOD_ID` and `AUTH_TEST_OPERATIONAL_PERIOD_ID` when set; otherwise both default to `CNTXT-TEST-2026`, independent of institutional period variables in `.env`.

For an empty test installation, use the one-time `admin:bootstrap` CLI with a temporary password and an email in the initial `GOOGLE_ALLOWED_DOMAINS`. Then configure OAuth from the admin panel; domain and secret changes are adopted by new API requests without restart. For teacher accounts, `auth:provision` still requires an active teacher row, and an administrator must explicitly link the verified Better Auth account to that teacher. Do not infer or create teacher links from email equality. Use `admin:access` only to grant or revoke additional verified administrators.

## Manual Testing: Project Drafts

Project drafts are part of the Node application. Automated tests cover their persistence; the following manual acceptance checks can be run in a non-production installation.

Once available in an isolated test environment, verify the following workflow:

1. Sign in with a test institutional account and open a group assigned to that account.
2. Complete only part of the project form, leaving required questions unanswered, and select **Save draft**.
3. Confirm that the draft is saved without requiring all submission fields to be completed.
4. Return to the main page and verify that the project appears with the **Draft** status.
5. Reopen the draft and confirm that the previously saved answers are restored.
6. Complete the required information, provide the applicable authorization, and submit the project.
7. Confirm that the project is no longer listed as a draft and is recorded as submitted.

Also verify that failed saves do not silently discard previously saved answers and that concurrent modifications are handled according to the project's version checks.

### Authorization and Student Data

Use synthetic student records for tests involving missing or withheld authorization.

Verify that draft answers can be preserved without persisting student identifications or team assignments when the applicable authorization has not been provided.

No real personal student data should be used in test fixtures, logs, or snapshots.

## Test Data and Privacy

Tests should use synthetic identities, student records, groups, and projects.

Avoid logging:

- Google access or identity tokens.
- Authentication cookies or credentials.
- Personal student information.
- Full database connection strings.
- Secret values or private service-account credentials.

Test failures should retain enough technical context to diagnose schema, transaction, validation, and authorization problems without exposing sensitive data.

## Interpreting Results

A complete test report should distinguish among:

- **Automated tests:** results from `npm test`.
- **Static validation:** TypeScript checks and build results.
- **Database integration tests:** actual PostgreSQL behavior.
- **External integration tests:** Google OAuth.
- **Deployment checks:** Node API, PostgreSQL, web proxy, and tunnel routing.
- **Manual acceptance tests:** user workflows, including drafts and project submission.

Passing local tests alone does not establish that a deployed environment is healthy. Deployment verification must also confirm database schema compatibility, required academic imports or migration-only seed data, correct institutional email data, and the expected authentication and authorization behavior.

See [DEPLOYMENT.md](DEPLOYMENT.md) for target-environment setup and operational validation procedures.
