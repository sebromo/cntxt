# CNTXT — Business Rules

This document records CNTXT's domain rules and product behavior. Runtime enforcement is defined by the application code; test coverage and verification procedures are documented in [TESTING.md](../../TESTING.md).

## 1. Identity and Group Access

- Node authenticates users through Better Auth sessions and enforces configured institutional email domains. When Google OAuth is enabled, the provider must return a verified institutional email.
- Academic teacher and student profiles and access accounts have independent lifecycles. CNTXT builds the Personas directory from these existing profiles and account links; it does not merge teacher and student records by name, email, or similar identifiers.
- A teacher account is linked to an imported teacher identity only when a verified account's normalized email belongs to an allowed institutional domain and matches that identity exactly and uniquely. The teacher must have an active academic group assignment; resource access still checks the specific period and group.
- Student accounts are linked automatically under the same verified-domain, exact-and-unique email rule when the imported student has an active enrollment. Resource access still checks the specific period, group, enrollment, and team membership.
- Identity reconciliation runs for authenticated API users, inside academic-import application transactions, and after an administrator corrects or removes a teacher/student institutional-email override. Either the account or academic data may arrive first. Ambiguous matches and identities claimed by another account are not linked and are recorded for diagnosis; administrators correct source records rather than manually linking accounts.
- Only `administrative` and `guest` are manually assignable. `teacher` and `student` access roles derive from academic identity links; their permission configuration remains separate. Legacy manual academic-role assignments are archived in the audit history before migration 019 removes them.
- Administrators retain full site control. The administrator panel can assign administrative-data or guest roles and edit the supported permissions for teacher, student, administrative, and guest roles. Server routes enforce those permissions; navigation visibility is not an authorization boundary.
- Administrative users may import and manage academic records and consult published results, but cannot administer site security. Guests see only assigned project summaries, without student identities, team submissions, or evaluations.
- Groups and enrollments are retrieved for the configured academic period.
- Teacher reads and writes must verify that the linked teacher is assigned to the relevant group. Student reads and writes must verify an explicit student link, active enrollment, and current team membership as appropriate. Local teacher/group corrections affect effective authorization while persisted foreign keys retain imported identifiers.
- A teacher without assigned groups receives an empty group list and cannot access group-scoped data. The application must not fall back to a general, unrestricted query.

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
- Student-selected team memberships are stored separately from the teacher's proposal and its versioned roster. An enrolled, explicitly linked student may select or change to an available team until an evaluation is published.
- Each team has one shared final submission with a title (150 characters maximum), summary (3,000 maximum), and conclusions (2,000 maximum). Any current team member may update it until its evaluation is published.
- Teachers evaluate teams in groups assigned to them. Four integer criteria (learning-outcome alignment, contextual relevance, feasibility, and evidence quality) use equal weight on a 0–5 scale. The displayed total is their arithmetic mean, from 0 to 5.
- Saving an evaluation does not publish it. Explicit publication makes the result visible only to students linked to current team members, locks the team's submission and membership, and makes the evaluation immutable.
- Guests may view only the assigned public project summary and team titles. Their response excludes student names, submissions, rubric scores, and observations.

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
- `Identificacion` and `IdentificacionDocente` remain text identifiers. `CodigoInterno` is the canonical course key. `AsignaturaSinonimo` and its program/department labels are stored separately and do not change course identity.
- `Identificacion` remains the student primary key because existing enrollments and project relationships reference it; `CodigoEstudiante` is retained only as an institutional input column and is not used as the key.
- `EmailInstitucional` is the only student email imported. `EmailInstitucionalDocente` is the only teacher email imported and, after trim/lowercase normalization, is the source for verified Google teacher authorization. A missing or non-unique teacher institutional email prevents authorization and is reported during preview.
- `Email`, `EmailDocente`, `TelefonoEstudiante`, `CelularEstudiante`, and `DireccionEstudiante` are excluded from staging, persistence, audit, summaries, and logs.
- `Asignatura` is the source course name. `AsignaturaSinonimo` is stored separately and takes precedence only as the display label. Curriculum data is not imported by this CSV flow.
- Only `matriculada` and `cancelada` are accepted enrollment states. An explicitly cancelled row becomes inactive. An enrollment absent from the uploaded file is reported but is not cancelled or deleted.
- Staging, validation, preview, and discrepancy inspection do not modify academic entities. Confirmation uses a transaction and rejects a stale preview fingerprint.

### Synchronization and conflict handling

- Import is idempotent. Missing source rows do not cause deactivation; only explicit enrollment status changes update enrollment activity.
- Duplicate or contradictory rows, mixed periods, unknown enrollment states, and conflicting teacher assignments are surfaced as row errors and cannot be applied.
- Local corrections are stored separately from imported values, audited, applied as effective values in workflows, and retained across later imports. Correcting a teacher/student institutional email triggers identity reconciliation; preview identifies when the incoming file differs from a local correction.
- Classroom student responses include only identification, first name, and last name. Institutional email is retained for academic administration and account recognition, not exposed by student-list workflows.

## 4. Migration and Data Handling

- Administrative record creation, local overrides, automatic and manual academic identity links, import confirmation, and allowlist changes are auditable. Admin access is granted by verified Better Auth user ID, not email.
- Site-role, role-permission, student-link, and guest-project changes are audited. The final site administrator cannot be removed.
- Historical data provisioning is managed separately from this application's runtime and source-data flow.
- The pre-import inspection reports counts and conflicts only. It must not expose personal data or write database records.

For automated and manual test procedures, see [TESTING.md](../../TESTING.md).
