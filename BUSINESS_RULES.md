# CNTXT — Business Rules

This document describes the business rules implemented by the platform-neutral backend and intended behavior of the application. The optional Cloudflare Worker delegates to the same backend; deployed behavior must still be verified before treating these rules as confirmed production behavior.

## 1. Identity and Group Access

- Node authenticates users through Better Auth sessions and enforces the institutional domain. When Google OAuth is enabled, the provider must return a verified institutional email. The optional Worker adapter accepts verified Google ID tokens during transition.
- A teacher account must be explicitly linked by an administrator to an academic teacher ID. The link uses a Better Auth user ID and verified provider identity; email equality alone never grants group access.
- Groups and enrollments are retrieved for the configured academic period.
- Every student or project read/write operation must verify that the linked teacher is assigned to the relevant group. Local teacher/group corrections affect effective authorization while persisted foreign keys retain imported identifiers.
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

## 3. Institutional Data Import

### Sources of truth

- PostgreSQL is the operational source used by teacher workflows. Administrators stage institutional CSV data and explicitly confirm a reviewed preview before it is applied.
- The parser requires the exact 27-column institutional header contract and supports UTF-8, BOM, quoted fields, and comma or semicolon delimiters. Uploads are disk-backed and bounded by file, record, and row limits.
- `Identificacion` and `IdentificacionDocente` remain text identifiers. The functional course code comes from the portion of `AsignaturaSinonimo` before ` - `; if that separator is absent, `CodigoInterno` is used.
- `Asignatura` is the source course name. `AsignaturaSinonimo` is stored separately and takes precedence only as the display label. Curriculum data is not imported by this CSV flow.
- Only `matriculada` and `cancelada` are accepted enrollment states. An explicitly cancelled row becomes inactive. An enrollment absent from the uploaded file is reported but is not cancelled or deleted.
- Staging, validation, preview, and discrepancy inspection do not modify academic entities. Confirmation uses a transaction and rejects a stale preview fingerprint.

### Course and group identification

- If a course code appears more than once across curriculum sheets, only its first occurrence in the configured processing order is imported. Later occurrences are ignored in full, even if their data differs. They are neither merged nor used to overwrite the first occurrence.
- The functional course code is derived from the portion of `AsignaturaSinonimo` before ` - `, when that separator is present. Otherwise, `CodigoInterno` is used.
- A group is identified using the functional course code and group number.
- Group numbers remain text to preserve leading zeros.

### Synchronization and conflict handling

- Import is idempotent. Missing source rows do not cause deactivation; only explicit enrollment status changes update enrollment activity.
- Duplicate or contradictory rows, mixed periods, unknown enrollment states, and conflicting teacher assignments are surfaced as row errors and cannot be applied.
- Local corrections are stored separately from imported values, audited, applied as effective values in teacher workflows, and retained across later imports. Preview identifies when the incoming file differs from a local correction.
- Only the student's identification, first name, and last name are retained. The student endpoint returns only these minimum fields.

## 4. Migration and Data Handling

- Google Sheets synchronization is no longer scheduled by the Node API or Worker. A token-protected manual seed action remains only for explicit migration/transition work.
- Administrative record creation, local overrides, teacher identity links, import confirmation, and allowlist changes are auditable. Admin access is granted by verified Better Auth user ID, not email.
- Historical data provisioning is managed separately from this application's runtime and source-data flow.
- The pre-import inspection reports counts and conflicts only. It must not expose personal data or write database records.

## 5. Verification Notes

These rules describe the intended application behavior; this document alone does not prove that every rule is enforced by a deployed Node API or optional Worker adapter.

In particular, verify the following before relying on these guarantees:

- **Authorization:** every relevant endpoint checks the authenticated teacher's assignment to the requested group.
- **Project validation:** required fields, catalog membership, curriculum hierarchy, student enrollment, team assignment, project numbering, and PIA integrations are validated server-side.
- **Transactions and concurrency:** related project records are saved atomically, and stale updates return HTTP `409`.
- **CSV import:** headers, row validation, preview, transactional apply, idempotence, stale-preview rejection, overrides, and absent-enrollment retention are covered by the isolated PostgreSQL integration suite.
- **Sheets transition:** no automatic scheduler should run; any manual seed action must be explicitly authorized and treated as migration work.
- **Teacher assignment recovery:** synchronization correctly resolves institutional teacher identities and repopulates the corresponding teacher and group records.
- **Migration state:** project-draft functionality and any associated schema changes are verified separately; the presence of rules here does not establish that those features are deployed.

See [DEPLOYMENT.md](DEPLOYMENT.md) for the known deployment and database concerns, and [TESTING.md](TESTING.md) for the required automated, integration, and manual tests.
