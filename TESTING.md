# CNTXT — Testing

## Test Commands

Run the following commands from the repository root:

```bash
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

Passing these tests does not establish that the deployed Worker, PostgreSQL schema, institutional data synchronization, or authentication flow is working correctly.

## PostgreSQL Integration Testing

The application uses PostgreSQL through Cloudflare Hyperdrive. CNTXT stores its data in the `cntxt` schema.

The development database contains imported institutional data, including catalogs, groups, students, enrollments, and curricula. These records are not substitutes for isolated test fixtures.

The following integration tests require coverage against an isolated PostgreSQL test environment:

- **Migrations:** verify migration ordering, checksums, schema changes, and behavior when migrations are reapplied.
- **Repositories:** test reads, writes, foreign keys, uniqueness constraints, and expected behavior when referenced records are missing.
- **Project persistence:** verify transactional saves, rollback on failure, and concurrent-update detection using project versions.
- **Domain validation:** test enrollments, teams, catalogs, IRAs, and integrations.
- **Authorization:** verify that a teacher can access permitted groups but cannot access groups assigned to other teachers.
- **Synchronization:** test Google Sheets-to-PostgreSQL writes, rollback on failure, repeated execution, and recovery after transient errors.

Database integration tests should use a dedicated test database or isolated schema with synthetic fixtures. They must not modify institutional records or production data.

## Synchronization Testing

The scheduled synchronization imports institutional catalogs, groups, enrollment data, and curricula from Google Sheets into PostgreSQL.

A successful `/health` response confirms database connectivity but does not establish that synchronization works.

Synchronization tests should verify:

1. Source spreadsheet headers and required columns are validated.
2. Catalog, group, enrollment, and curriculum records are mapped to the correct database columns.
3. Institutional teacher emails are sourced exclusively from `EmailInstitucionalDocente`.
4. Duplicate and contradictory records are handled according to the import rules.
5. Writes are transactional, with rollback when an operation fails.
6. Repeated synchronization does not create duplicate records or corrupt existing relationships.
7. Records absent from the source are deactivated rather than deleted.
8. Successful runs produce an explicit completion log, and failures expose enough diagnostic information to identify the cause without logging personal data.

The deployed synchronization has previously failed because the code referenced `catalog_items.name`, while the database contains `catalog_items.catalog_item_name`. This is a known schema-compatibility failure that must be covered by synchronization integration tests.

Migration 006 also renamed the institutional teacher email fields and cleared legacy email values. Tests must verify that synchronization correctly populates `teachers.teacher_email_institutional` and `academic_groups.teacher_email_institutional_snapshot`.

## Authentication and Authorization Testing

Authentication uses Google identity tokens. API routes validate the token, require a verified email, and restrict access to the institutional domain.

Tests should cover:

- Valid institutional identities.
- Invalid, expired, or incorrectly signed tokens.
- Unverified email addresses.
- Accounts outside the permitted institutional domain.
- Requests without authentication.
- Access to groups owned by the authenticated teacher.
- Attempts to access another teacher's groups or projects.
- Authorization behavior when a group has no valid teacher assignment or its institutional email cannot be resolved.

OAuth integration tests require a configured Google client and an authorized frontend origin. If an external provider is unavailable, report that limitation separately from local test results.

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
- **Deployment checks:** Worker configuration and runtime behavior.
- **Manual acceptance tests:** user workflows, including drafts and project submission.

Passing local tests alone does not establish that a deployed environment is healthy. Deployment verification must also confirm database schema compatibility, successful synchronization, correct institutional email data, and the expected authentication and authorization behavior.