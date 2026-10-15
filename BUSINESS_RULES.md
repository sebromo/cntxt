# CNTXT — Business Rules

This document describes the business rules implemented in the Cloudflare Worker and the intended behavior of the application. The rules should be verified against the current code and deployment before being treated as confirmed production behavior.

## 1. Identity and Group Access

- Only Google ID tokens with the configured audience, a verified email address, and the institutional domain `pascualbravo.edu.co` are accepted.
- Groups and enrollments are retrieved for the configured academic period.
- Every student or project read/write operation must verify that the authenticated teacher is assigned to the relevant group.
- A teacher without assigned groups receives `NO_GROUPS`. The application must not fall back to a general, unrestricted query.

## 2. Classroom Projects

### Required information and validation

- A project requires a group, data-processing consent, a title, and a project statement.
- At least one IRA, one project/team, students assigned to each team, and a context for each team are required.
- Selected catalog items must exist in the active catalogs. Selected IRAs must belong to the corresponding curriculum.
- The curriculum hierarchy is **URA → ERA → IRA**. An IRA's identity includes its parent URA and ERA because the same label may occur under different parents.
- The project number must be an integer between 1 and 999, inclusive. It must be unique within the applicable project scope.
- Every team must have a title.
- Project types are `PA` and `PIA`. A `PIA` requires valid integrations with groups from the configured academic period.
- Every assigned student must be enrolled in the relevant group and may belong to no more than one team within the project.

### Persistence and concurrency

- The persisted project status remains `Enviado`.
- Academic period, course, group, teacher, and student identifiers are stored as text to preserve their original representation, including leading zeros where applicable.
- Each update must include the version previously read by the frontend. A concurrent modification must return HTTP `409 Conflict` rather than silently overwrite newer data.
- Saving a project and its related IRAs, catalog selections, teams, contexts, integrations, and team members must occur within a single database transaction.
- Related teacher and course information is also stored as snapshots to preserve historical context when institutional records change.

## 3. Institutional Data Sources and Synchronization

### Sources of truth

- Google Sheets remains the source of catalog, enrollment, and curriculum data.
- The canonical course name in `courses.name` comes exclusively from the `Asignatura` column of the enrollment spreadsheet.
- `AsignaturaSinonimo` is stored separately and takes precedence only as the display label shown to teachers. Curriculum imports must not overwrite the canonical course name.
- An enrollment row without `Asignatura` aborts synchronization. The system must not retain an obsolete name or replace it with a name from the curriculum spreadsheet.
- The enrollment spreadsheet must contain all 27 expected columns. Only records for the configured academic period are processed.

### Course and group identification

- If a course code appears more than once across curriculum sheets, only its first occurrence in the configured processing order is imported. Later occurrences are ignored in full, even if their data differs. They are neither merged nor used to overwrite the first occurrence.
- The functional course code is derived from the portion of `AsignaturaSinonimo` before ` - `, when that separator is present. Otherwise, `CodigoInterno` is used.
- A group is identified using the functional course code and group number.
- Group numbers remain text to preserve leading zeros.

### Synchronization and conflict handling

- Synchronization updates existing records and marks records that are no longer present in the source as inactive. It must not delete historical records or enrollments that are still referenced.
- Duplicate identifiers, unexpected headers, contradictory curriculum information, or missing mandatory enrollment data abort the transaction.
- Missing teacher identity or email must not cause groups or enrollments to be discarded. Such records remain unassigned and inaccessible to teachers until a subsequent synchronization resolves the source data.
- If institutional sources contradict one another about a teacher assignment, the assignment remains unresolved rather than selecting a teacher arbitrarily.
- The enrollment reader requests only the columns required for groups, teachers, and enrollments.
- Only the student's identification, first name, and last name are retained. The student endpoint returns only these minimum fields.

## 4. Migration and Data Handling

- The current synchronization flow writes Google Sheets data directly to PostgreSQL.
- Firebase/Firestore is not part of the intended source-data or runtime flow for this implementation.
- The pre-import inspection reports counts and conflicts only. It must not expose personal data or write database records.

## 5. Verification Notes

These rules describe the intended application behavior; this document alone does not prove that every rule is enforced by the currently deployed Worker.

In particular, verify the following before relying on these guarantees:

- **Authorization:** every relevant endpoint checks the authenticated teacher's assignment to the requested group.
- **Project validation:** required fields, catalog membership, curriculum hierarchy, student enrollment, team assignment, project numbering, and PIA integrations are validated server-side.
- **Transactions and concurrency:** related project records are saved atomically, and stale updates return HTTP `409`.
- **Synchronization:** the deployed Worker matches the PostgreSQL schema and successfully completes imports.
- **Teacher assignment recovery:** synchronization correctly resolves institutional teacher identities and repopulates the corresponding teacher and group records.
- **Migration state:** project-draft functionality and any associated schema changes are verified separately; the presence of rules here does not establish that those features are deployed.

See `DEPLOYMENT.md` for the known deployment and database concerns, and `testing.md` for the required automated, integration, and manual tests.