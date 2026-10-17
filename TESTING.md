# CNTXT — Testing

## Test Commands

Run the following commands from the repository root:

```bash
npm run db:migrate-auth -w @cntxt/api
npm run typecheck
npm test
npm run build
npm run deploy:dry-run -w @cntxt/worker
```

These commands check TypeScript correctness, execute the automated test suite, build the application, and perform a Worker deployment dry run.

Current automated tests use synthetic data. Coverage includes:

- Shared validation rules and contracts.
- Conversion of Google Sheets rows into academic groups and curricula.
- Repeated IRA labels under different ERA parents.
- Rejection of contradictory source records.
- Expected constraints in versioned database migrations.
- Identity-link authorization and denial of email-only access.
- CSV header/delimiter parsing, staged import validation, transactional application, idempotence, preview fingerprints, local overrides, and explicit enrollment cancellation.

Passing these tests does not establish that a deployed Node API, PostgreSQL schema, institutional data synchronization, or authentication flow is working correctly. The optional Worker adapter requires separate compatibility validation if it remains deployed.

## PostgreSQL Integration Testing

The Node API uses PostgreSQL through `DATABASE_URL` with the restricted runtime role. Migration setup uses `MIGRATION_DATABASE_URL` with the dedicated schema owner. The optional Worker adapter maps Hyperdrive to the same backend contract. CNTXT stores its data in the `cntxt` schema.

The development database contains imported institutional data, including catalogs, groups, students, enrollments, and curricula. These records are not substitutes for isolated test fixtures.

The opt-in academic import integration suite uses `CNTXT_IMPORT_TEST_DATABASE_URL`. It requires a dedicated PostgreSQL database with `test` in its name and rejects URLs matching `DATABASE_URL` or `AUTH_TEST_DATABASE_URL`. It applies migrations and uses only synthetic, test-prefixed identifiers. Example:

```bash
export CNTXT_IMPORT_TEST_DATABASE_URL=postgres://localhost:5432/cntxt_import_test
npx vitest run packages/backend/tests/academic-imports.test.ts
```

For explicitly authorized local development validation, the academic import suite also has a guarded mode for the existing `cntxt` database. It requires `NODE_ENV=development`, `CNTXT_LOCAL_DATABASE_TESTS=1`, `CNTXT_IMPORT_TEST_DATABASE_URL` identical to `DATABASE_URL`, a loopback PostgreSQL host, database path `/cntxt`, and role `cntxt`. The schema must already exist; this mode does not create databases, roles, or schemas. It uses synthetic identifiers and cleanup hooks. Never enable this mode against a remote host or production data.

The following integration tests should use an isolated PostgreSQL test environment:

- **Migrations:** verify migration ordering, checksums, schema changes, and behavior when migrations are reapplied.
- **Repositories:** test reads, writes, foreign keys, uniqueness constraints, and expected behavior when referenced records are missing.
- **Project persistence:** verify transactional saves, rollback on failure, and concurrent-update detection using project versions.
- **Domain validation:** test enrollments, teams, catalogs, IRAs, and integrations.
- **Authorization:** verify that a teacher can access permitted groups but cannot access groups assigned to other teachers.
- **Academic import:** the opt-in suite verifies transactional application, repeated-import idempotence, explicit cancellation, absent-enrollment retention, local corrections, stale-preview rejection, and teacher-assignment conflicts.

Database integration tests should use a dedicated test database or isolated schema with synthetic fixtures. They must not modify institutional records or production data.

## Institutional CSV Testing

The admin CSV workflow imports only the exact 27-column institutional academic contract. Sheets synchronization is not scheduled; its protected manual seed action is migration-only.

A successful `/health` response confirms database connectivity but does not establish that synchronization works.

Import tests should verify:

1. Source spreadsheet headers and required columns are validated.
2. `Identificacion`/`IdentificacionDocente` remain text; course code uses the alias prefix only when ` - ` is present and otherwise falls back to `CodigoInterno`.
3. Only `matriculada` and `cancelada` are accepted; absence from a later file does not cancel or delete an enrollment.
4. Contradictory enrollment, group, course, or teacher rows are invalidated and cannot be applied.
5. Staging and preview do not write academic entities; confirmation is transactional and rejects stale fingerprints.
6. Repeated imports are idempotent, and local corrections remain effective while incoming differences appear in preview.
7. Synthetic performance coverage can be enabled with `CNTXT_IMPORT_BENCHMARK=1`; use an isolated `CNTXT_IMPORT_TEST_DATABASE_URL` by default. The guarded local-development mode above is permitted only for explicit validation against the existing loopback `cntxt` database, uses synthetic rows, and may need extended Vitest timeouts.

The application does not run an automatic Sheets writer. Do not use the manual migration seed route as a recurring production synchronization job.

## Authentication and Authorization Testing

The Node API uses Better Auth Google redirect OAuth and PostgreSQL-backed sessions. The retained Worker continues to accept Google identity tokens during transition.

Tests should cover:

- Verified institutional identities and rejection of unverified addresses or domain lookalikes.
- Session persistence, expiry, and sign-out revocation.
- Better Auth cookie requests with credentials and requests without a valid session.
- Invalid, expired, or incorrectly signed Bearer tokens on the retained Worker.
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

Project drafts are deployed to [the staging site](https://cntxt-web-staging.pages.dev). Migration 007 is applied, and the compatible Worker and frontend versions are live. Automated tests pass; the following manual acceptance checks are still pending.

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
- **External integration tests:** Google OAuth and Sheets access.
- **Deployment checks:** Node API, PostgreSQL, web proxy, and optional Worker adapter runtime behavior.
- **Manual acceptance tests:** user workflows, including drafts and project submission.

Passing local tests alone does not establish that a deployed environment is healthy. Deployment verification must also confirm database schema compatibility, required academic imports or migration-only seed data, correct institutional email data, and the expected authentication and authorization behavior.

See [DEPLOYMENT.md](DEPLOYMENT.md) for target-environment setup and operational validation procedures.
