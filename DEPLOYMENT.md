# CNTXT — Deployment and Operations

## Current Environment

CNTXT is a React/TypeScript web application with a Cloudflare Workers/TypeScript API and PostgreSQL accessed through Cloudflare Hyperdrive.

- **Frontend:** React, TypeScript, and Vite, located in `apps/web`.
- **API:** Cloudflare Worker `cntxt-api`, located in `apps/worker`.
- **Database:** PostgreSQL, using the dedicated `cntxt` schema.
- **Database connectivity:** Existing Cloudflare Hyperdrive binding, `HYPERDRIVE`.
- **Institutional data sources:** Google Sheets.
- **Authentication:** Google identity tokens, restricted to the institutional domain.
- **Staging frontend:** [cntxt-web-staging.pages.dev](https://cntxt-web-staging.pages.dev).
- **Production frontend:** No production Pages project is configured.
- **Worker environment:** `cntxt-api` is deployed in Cloudflare's `production` slot with `ENVIRONMENT=staging`.
- **Latest Worker version:** `312fce37-13a7-47fc-aa08-5b25030dcf59`.

The PostgreSQL database is shared with other applications. CNTXT stores its application data in the `cntxt` schema.

### Database Migration Status

Migrations 1–6 are recorded in `cntxt.schema_migrations`:

| Version | Migration |
|---|---|
| 1 | `initial_cntxt_schema` |
| 2 | `teacher_email_default` |
| 3 | `unassigned_teacher_groups` |
| 4 | `curriculum_hierarchy` |
| 5 | `explicit_entity_column_names` |
| 6 | `institutional_teacher_email` |
| 7 | `project_drafts` |

Migration 007, which creates `cntxt.project_drafts`, was applied to the staging database on 2026-10-15. The API and frontend draft functionality were deployed to the staging environment on the same date.

Versions 1–7 are recorded in the migration ledger. The migration endpoint inspection confirmed that the draft table and its indexes exist. This does not, by itself, establish that synchronization or all application operations are working correctly.

### Synchronization Status

An earlier Worker version produced the following PostgreSQL error during scheduled synchronization:

`column "name" of relation "catalog_items" does not exist`

The schema uses `cntxt.catalog_items.catalog_item_name`. The Worker was updated to use the current column name, and a subsequent scheduled synchronization completed with 83 catalogs, 2,875 groups, 10,537 students, and 49 curricula. The currently deployed Worker health endpoint also returns `ok`.

The latest previously confirmed database row-count estimates were:

| Table | Estimated rows |
|---|---:|
| `catalog_items` | 83 |
| `academic_groups` | 2,875 |
| `students` | 10,537 |
| `teachers` | 830 |
| `enrollments` | 54,999 |
| `curricula` | 49 |
| `curriculum_uras` | 49 |
| `curriculum_eras` | 190 |
| `curriculum_iras` | 944 |

These are estimates, not a replacement for checking scheduled execution logs.

Migration 006 cleared legacy teacher email values before they could be repopulated from the institutional source. The relevant current columns are:

- `cntxt.teachers.teacher_email_institutional`
- `cntxt.academic_groups.teacher_email_institutional_snapshot`

Their current population status must be verified independently.

A previous repeated migration `apply` invocation returned `column "email" does not exist`, despite the migration ledger showing versions 1–6. Applying migration 007 later returned only `[7]` and the inspection confirmed the table was created; the earlier discrepancy remains unexplained.

## PostgreSQL Requirements

CNTXT uses the `cntxt` schema exclusively. Other applications' schemas and objects are outside CNTXT's database model.

The development database uses the PostgreSQL role `app_user`. In a new environment, a database administrator can create the `cntxt` schema and grant the application role `USAGE` and `CREATE` privileges on that schema, avoiding unnecessary database-wide privileges.

### Schema and Data Model

The database stores periods, teachers, courses, academic groups, students, enrollments, curricula, catalogs, classroom projects, and project-related teams and integrations.

The curriculum hierarchy is:

`URA → ERA → IRA`

IRA labels can repeat under different parent outcomes. Their identity therefore depends on the course and parent hierarchy, rather than on the visible label alone.

Identifiers such as `student_id`, `group_id`, and `project_id` are stored as text. Academic groups are identified by period and group identifier. Foreign keys connect enrollments, groups, students, projects, and team-related records.

Project updates use transactions and version checks to detect concurrent modifications. Historical snapshots preserve selected values associated with project records.

## Secrets and Configuration

The Worker uses the following configuration:

| Setting | Purpose |
|---|---|
| `HYPERDRIVE` | Existing Cloudflare Hyperdrive database binding |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | Service-account credentials for reading institutional Google Sheets |
| `GOOGLE_CLIENT_ID` | Google OAuth client used to validate identity tokens |
| `DATABASE_MIGRATION_TOKEN` | Token required for protected database migration operations |
| `PERIODO_MATRICULAS` | Enrollment period configuration |
| `PERIODO_OPERATIVO` | Operational period configuration |
| Google Sheets IDs | Identifiers of the institutional source spreadsheets |
| Allowed origins and domains | Frontend origin and institutional access configuration |

Secret values must be stored as Worker secrets rather than committed to the repository or exposed through frontend `VITE_*` variables.

The Google OAuth client must authorize the deployed frontend origin. API routes under `/api/*` validate Google identity tokens and enforce institutional-domain restrictions and application authorization rules.

## Institutional Data Synchronization

Google Sheets is the source for institutional catalogs, curricula, groups, and enrollment data. Synchronization writes this data to PostgreSQL; Firebase/Firestore is not part of the normal execution path of this application.

The scheduled Worker uses the cron expression currently configured in Cloudflare. During testing, the configured schedule has been `*/10 * * * *`, which runs every ten minutes. The intended regular operating schedule is `0 */6 * * *`, which runs every six hours.

The active schedule should be confirmed against the deployed Worker configuration before relying on either interval.

### Synchronization Behavior

The synchronization process validates source structure and duplicate records before writing data. Database writes are transactional, and missing source records are deactivated rather than deleted, preserving references and project history.

The synchronization is designed to update:

- Catalog items.
- Academic groups and teacher assignments.
- Students and enrollments.
- Curricula and their URA/ERA/IRA hierarchy.

A successful health check confirms database connectivity, not successful synchronization. Synchronization health must be verified through the scheduled execution logs and resulting database state.

### Course Names and Aliases

`cntxt.courses.course_name` is populated from the `Asignatura` column in the enrollment source.

`AsignaturaSinonimo` is stored in `cntxt.courses.course_alias` when available. Curriculum synchronization updates curriculum records and their hierarchy but does not replace the course name.

### Institutional Teacher Emails

The authoritative teacher email source is `EmailInstitucionalDocente`.

The legacy `EmailDocente` field is not used as a fallback. The institutional email is stored in PostgreSQL as `teacher_email_institutional` and exposed through the API and shared contracts as `emailDocenteInstitucional`.

Migration 006 renamed the relevant email fields to identify their institutional purpose and cleared legacy teacher and group email values that might have originated from the ambiguous source. These fields require successful synchronization from the authoritative source to be repopulated.

Project email snapshots are retained as historical project data.

### Importing Curriculum Data

The order of spreadsheet IDs in `GOOGLE_SHEETS_CURRICULUM_IDS` determines which source takes precedence when a course code appears more than once. Only the first occurrence is imported; subsequent occurrences are ignored rather than merged or used to overwrite the first curriculum.

The initial development import produced 49 unique course curricula.

## Database Migration Operations

Database migrations are versioned SQL files under:

`apps/worker/src/db/migrations/`

The migration mechanism records applied versions and checksums in `cntxt.schema_migrations`. Migration operations support inspection and application through a protected Worker endpoint.

Migration operations require:

- `ENVIRONMENT=migration`.
- The `DATABASE_MIGRATION_TOKEN` secret.
- The appropriate migration-action header.

The `inspect` action reports database and migration state without changing the schema. The `apply` action applies pending migrations.

The development data initialization process also supports `seed-inspect` and `seed-sheets`. The inspection operation reports counts and conflicts without returning personal records. The seed operation rereads and validates the institutional sources before writing catalogs, enrollments, and curricula in a transaction.

These operations use Google Sheets as the source and do not import Firebase/Firestore collections.

## TLS and Network Security

PostgreSQL connectivity uses the existing Cloudflare Workers VPC Service and Hyperdrive configuration.

The current configuration includes a TLS certificate-verification exception because PostgreSQL uses a self-signed certificate. Replacing that certificate with one trusted by the client and restoring certificate verification is a pending security improvement.

## Validation and Deployment

The following commands provide local validation:

```bash
npm run typecheck
npm test
npm run build
npm run deploy:dry-run -w @cntxt/worker
```

Frontend deployment to Cloudflare Pages is separate from Worker deployment.

Before a production release, the environment must have validated database permissions, applied migrations, verified institutional data sources, reconciled project data, passing PostgreSQL integration tests, and the correct Google OAuth authorized origins.

The existing migration history, database health endpoint, and row counts are useful checks, but none alone establishes production readiness.