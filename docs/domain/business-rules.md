# CNTXT — Business Rules

This document records CNTXT's domain rules and product behavior. Runtime enforcement is defined by the application code; test coverage and verification procedures are documented in [TESTING.md](../../TESTING.md).

## 1. Identity and Group Access

- Node authenticates users through Better Auth sessions and enforces configured institutional email domains. When Google OAuth is enabled, the provider must return a verified institutional email.
- A Better Auth account is the authoritative user identity, name, institutional email, and verification state. Academic teacher and student records can exist before or without an account; imports never create accounts or overwrite account data.
- The People directory presents an account and supplementary academic records together only through exact, normalized institutional-email matches. Names, partial matches, and legacy identity-link rows never associate people; ambiguous academic email matches are excluded from resource authorization and reported for correction.
- Administrators independently assign `teacher`, `student`, `administrative`, and `guest` roles. These roles may coexist and do not require academic records. Academic imports, participation changes, and email matches never assign, remove, or alter site roles; `administrator` remains operator-provisioned through `admin_users`.
- A teacher's academic resources require a verified account with one exact, normalized teacher-email match and an active assignment to the requested group and period. Student resources require a verified account with one exact, normalized student-email match, an active enrollment, and the relevant team/resource membership.
- There is no routine account-to-academic linking workflow or reconciliation job. Legacy link tables remain compatibility/audit data only. Import previews report account/source name or email discrepancies without changing account data or site roles.
- Administrators retain full site control. They can assign the four ordinary roles and configure each role's supported permissions independently. Server routes enforce permissions and resource scope; navigation visibility is not an authorization boundary.
- Administrative users may import and manage academic records and consult published results, but cannot administer site security. Guests see only assigned project summaries, without student identities, team submissions, or evaluations.
- Groups and enrollments are retrieved for the configured academic period.
- Teacher reads and writes must verify that the uniquely email-matched teacher is assigned to the relevant group. Student reads and writes must verify the uniquely email-matched student, active enrollment, and current team membership as appropriate. Local teacher/group corrections affect effective authorization while persisted foreign keys retain imported identifiers.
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
- Local corrections are stored separately from imported values, audited, applied as effective values in workflows, and retained across later imports. Import preview reports differences from local corrections and from account-authoritative names/emails; it never reconciles links or changes account data.
- Classroom student responses include only identification, first name, and last name. Institutional email is retained for academic administration and account recognition, not exposed by student-list workflows.

## 4. Migration and Data Handling

- Administrative record creation, local overrides, role assignment, import confirmation, and allowlist changes are auditable. Legacy identity links are retained and migration 023 records their email-match status and duplicate academic email conflicts; they do not grant roles or resource access. Admin access is granted by verified Better Auth user ID, not email.
- Site-role, role-permission, student-link, and guest-project changes are audited. The final site administrator cannot be removed.
- Historical data provisioning is managed separately from this application's runtime and source-data flow.
- The pre-import inspection reports counts and conflicts only. It must not expose personal data or write database records.

For automated and manual test procedures, see [TESTING.md](../../TESTING.md).
