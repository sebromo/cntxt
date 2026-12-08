# CNTXT — Authentication and Authorization

This document describes authentication and authorization for the Node.js 26,
Express 5 API and identifies validation required before production use.

## 1. Authentication

- The Node frontend uses Better Auth sessions stored with users and accounts in PostgreSQL under the `cntxt` schema. **Servidor → Autenticación** controls password/Google login and allowed email domains; **Servidor → HTTP** controls the canonical URL and frontend origins. Changes activate in-process without rebuilding the frontend or restarting the API.
- Google sign-in requires a verified email whose domain exactly matches one of the configured domains. The `hd` parameter can guide Google account selection, but CNTXT enforces the allowlist server-side during OAuth and on API sessions. Gmail consumer accounts do not use a hosted-domain hint.
- Public password sign-up is disabled. The one-time `admin:bootstrap` CLI creates the first administrator without requiring an active teacher row. The `auth:provision` CLI remains available for active teachers; neither command creates teacher identity links.
- The institutional email is not sufficient by itself to grant academic access. CNTXT automatically links a verified Better Auth account only when its normalized email is in the active institutional-domain allowlist and matches exactly one active, assigned teacher or enrolled student identity. A matching domain never creates an academic role without an imported academic identity and assignment.
- Reconciliation runs in the authenticated API actor flow and in the transaction that applies academic imports. It is idempotent, serialized against concurrent reconciliation, and keeps period-specific groups and enrollments as the source of resource access. Ambiguous matches and identities already claimed by another account are not linked and are recorded in the academic audit history for administrator review.
- Administrators do not manually link accounts to academic identities. Correct the institutional email or source record instead; the correction is audited and triggers reconciliation. Conflicts remain visible for diagnosis and never cause a guessed association.
- Google implicit sign-up is disabled. A verified institutional Google account may link to the pre-provisioned Better Auth user with the same email; a different or unverified email is rejected.
- The frontend reads enabled login methods from `/api/auth/options`; `VITE_AUTH_MODE` is no longer the source of truth. The Google Client Secret is encrypted in PostgreSQL with AES-256-GCM using an HKDF-SHA-256 key derived from `BETTER_AUTH_SECRET` with a CNTXT-specific context. It is never returned by the settings API or included in the frontend bundle.
- The login page shows Google sign-in and its configured-domain selector only when the active auth runtime has Google credentials and at least one allowed domain. Password login remains available whenever enabled, independent of Google configuration. If the public login-options request is unavailable, the page still displays the local sign-in form so a pre-provisioned administrator can try to recover access; Better Auth and the server continue to enforce the active login configuration, and public sign-up remains disabled. The selector sends `hd` as an account-selection hint for non-Gmail domains; the server still validates the verified email against the configured allowlist.
- The API accepts Better Auth's HttpOnly, SameSite=Lax session cookie; cookies are Secure when `BETTER_AUTH_URL` uses HTTPS. The API rechecks the persisted user's verified email and institutional domain before creating a trusted actor. A verified account outside that domain is accepted only when it has an explicitly provisioned guest role.
- The Node browser client does not store or send identity tokens. It uses the Better Auth session and sends cookies with API requests.
- The site administrator role is backed by the existing `admin_users` allowlist. Every Server endpoint checks this table on the backend, independently of navigation visibility or academic permissions. Administrators can assign only the administrative and guest roles; teacher and student roles derive from recognized academic identities. The supported permissions for all four configurable roles remain independently configurable.
- Session lifetime and refresh intervals are persistent Server settings. Updates rebuild the in-process Better Auth runtime and cap existing session expirations when the configured lifetime is reduced. Maintenance mode is enforced by the API for ordinary users while preserving administrator access to Server.
- Server diagnostics expose only selected runtime, database, storage, and migration status; environment contents, database credentials, authentication secrets, and secret file contents are never returned.

## 2. Resource-Level Authorization

- The application context must list only active groups assigned to the teacher explicitly linked through `teacher_auth_links.auth_user_id` to the authenticated Better Auth user ID for the configured academic period. Provider issuer/subject values support link validation; they do not independently grant resource access.
- Reading enrollment data or a project requires verification of the teacher–group assignment in PostgreSQL.
- Saving a project must repeat the same authorization check within the database transaction.
- Listing project drafts requires `project.register` and is limited to the linked, active teacher's currently assigned groups.
- Integration-course searches and curricula require project-registration permission and return only the fields needed by that workflow.
- Student team selection and submission access require an explicit student link plus an active enrollment in the project group. Evaluation access requires the evaluator to be assigned to that group, except for a site administrator.
- Student results are limited to published evaluations for their selected teams. Teacher and administrative result access is permission-gated; publication freezes the team submission. Guest access is limited to administrator-assigned public summaries.
- Logo and home-banner upload/removal, plus site color-theme changes, require site-administrator access. Public branding endpoints serve only validated PNG, JPEG, or WebP files and the configured theme; uploaded images and theme settings are stored in the persistent branding volume. Theme updates are checked for WCAG AA text contrast before they are saved.

Authorization must be enforced server-side for every relevant endpoint. Hiding data or restricting navigation in the frontend is not sufficient.

### Role and resource matrix

The permissions below are the repository's default role capabilities. Administrators can change the supported capabilities for configurable roles; each request reads current permissions from PostgreSQL. Identity links, ownership, active enrollment, assignment, publication state, and route-specific administrator checks remain additional requirements.

| Resource                         | Student                                                                                            | Teacher                                                                                                             | Administrative                       | Guest                                                                | Site administrator                                                                              |
| -------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Projects and drafts              | Project/team data only through eligible linked-student workflows                                   | `project.register`; explicit active teacher link and assigned active group. Draft listing requires this permission. | No project permission by default     | No direct project access; only granted summaries                     | Has all site capabilities; project routes still enforce their resource-specific ownership rules |
| Teams and submissions            | `team.choose`, `team.submit`; own linked identity, active enrollment, and eligible team membership | `project.evaluate`; assigned group required                                                                         | No team permission by default        | No direct team access                                                | Administrator exception applies only where the route explicitly implements it                   |
| Evaluations and results          | `results.view_own`; published results for selected teams                                           | `project.evaluate`, `results.view_assigned`; assigned groups                                                        | `results.view_all`                   | No evaluation access; `guest.summary` returns only granted summaries | All site capabilities; endpoint-specific checks still apply                                     |
| Academic records and imports     | No administrative access                                                                           | Assigned-group academic data only; no administrative record management by default                                   | `academic.import`, `academic.manage` | No access                                                            | Administrator-protected operations                                                              |
| Identity links and account roles | No administration                                                                                  | No administration                                                                                                   | No administration by default         | No administration                                                    | Administrator-protected operations                                                              |
| Site configuration               | No access                                                                                          | No access                                                                                                           | No access by default                 | No access                                                            | Administrator-protected operations                                                              |

`teacher` and `student` roles are inferred from explicit identity-link rows rather than manually assigned. A verified, allowlisted, exact-and-unique match is required. The Personas directory reads accounts and the existing teacher/student profiles together; it does not merge unlinked profiles by name or email. Administrators are recognized by `admin_users` and receive all site capabilities through the authorization policy; this does not create an academic identity link or bypass resource checks unless a route defines an administrator exception.

## 3. Administrator Access Management

Grant or revoke additional site administrators only with verified Better Auth user IDs. The CLI requires an explicit `DATABASE_URL`, does not load `.env`, and does not infer authority from email:

```bash
DATABASE_URL="$DATABASE_URL" npm run admin:access -w @cntxt/api -- grant <target-user-id> <operator-user-id>
DATABASE_URL="$DATABASE_URL" npm run admin:access -w @cntxt/api -- revoke <target-user-id> <operator-user-id>
```

- Teacher and student links are reconciled automatically from imported academic assignments, verified institutional accounts, and corrected academic emails. Review the academic audit history for ambiguous or conflicting matches and correct the institutional source data; there is no routine manual-link operation.

## 4. Related Documentation

- [Deployment](../operations/deployment.md) — deployment configuration, database permissions, migrations, and known operational issues.
- [TESTING.md](../../TESTING.md) — required authentication, authorization, integration, and manual tests.
- [Business Rules](../domain/business-rules.md) — domain rules governing groups, enrollments, and classroom projects.
