# CNTXT — Authentication and Authorization

This document describes authentication and authorization for the Node.js 26,
Express 5 API and identifies validation required before production use.

## 1. Authentication

- The Node frontend uses Better Auth sessions stored with users and accounts in PostgreSQL under the `cntxt` schema. **Servidor → Autenticación** controls password/Google login and allowed email domains; **Servidor → HTTP** controls the canonical URL and frontend origins. Changes activate in-process without rebuilding the frontend or restarting the API.
- Google sign-in requires a verified email whose domain exactly matches one of the configured domains. The `hd` parameter can guide Google account selection, but CNTXT enforces the allowlist server-side during OAuth and on API sessions. Gmail consumer accounts do not use a hosted-domain hint.
- Public password sign-up is disabled. The one-time `admin:bootstrap` CLI creates the first administrator without requiring an active teacher row. The `auth:provision` CLI remains available for active teachers; neither command creates teacher identity links.
- The institutional email is verified contact metadata, not an authorization key. Administrators explicitly link a Better Auth user ID and provider subject to a teacher ID; email matching never auto-claims an academic identity.
- Student identity is also linked explicitly by an administrator from a verified Better Auth account to a student record; matching email or identification text alone never grants access.
- Google implicit sign-up is disabled. A verified institutional Google account may link to the pre-provisioned Better Auth user with the same email; a different or unverified email is rejected.
- The frontend reads enabled login methods from `/api/auth/options`; `VITE_AUTH_MODE` is no longer the source of truth. The Google Client Secret is encrypted in PostgreSQL with AES-256-GCM using an HKDF-SHA-256 key derived from `BETTER_AUTH_SECRET` with a CNTXT-specific context. It is never returned by the settings API or included in the frontend bundle.
- The login page shows Google sign-in and its configured-domain selector only when the active auth runtime has Google credentials and at least one allowed domain. Password login remains available whenever enabled, independent of Google configuration. If the public login-options request is unavailable, the page still displays the local sign-in form so a pre-provisioned administrator can try to recover access; Better Auth and the server continue to enforce the active login configuration, and public sign-up remains disabled. The selector sends `hd` as an account-selection hint for non-Gmail domains; the server still validates the verified email against the configured allowlist.
- The API accepts Better Auth's HttpOnly, SameSite=Lax session cookie; cookies are Secure when `BETTER_AUTH_URL` uses HTTPS. The API rechecks the persisted user's verified email and domain before creating the trusted actor passed to Express route handlers and application services.
- The Node browser client does not store or send identity tokens. It uses the Better Auth session and sends cookies with API requests.
- The site administrator role is backed by the existing `admin_users` allowlist. Every Server endpoint checks this table on the backend, independently of navigation visibility or academic permissions. Administrators can assign the administrative and guest roles and configure the supported permissions for teacher, student, administrative, and guest roles.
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
- Logo upload/removal requires site-administrator access. The public logo endpoint serves only validated PNG, JPEG, or WebP content from the persistent branding volume.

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

`teacher` and `student` roles are inferred from explicit identity-link rows rather than manually assigned. Administrators are recognized by `admin_users` and receive all site capabilities through the authorization policy; this does not create an academic identity link or bypass resource checks unless a route defines an administrator exception.

## 3. Validation Status

Automated tests cover exact multi-domain matching, settings validation/encryption, versioned auth replacement, runtime login-option discovery, migration schema, and draft authorization against explicit teacher links. Opt-in PostgreSQL integration tests exercise Better Auth sign-in, session persistence/expiry/revocation, cross-teacher resource access, draft permission and assignment scoping, academic-administration persistence, and server/OAuth settings on `AUTH_TEST_DATABASE_URL`. A real Google redirect/callback remains a manual local integration check requiring a test OAuth client and registered callback.

Local session checks do not establish that production database permissions, OAuth settings, resource authorization, or application workflows are correctly configured.

**Do not deploy to production until authentication, database permissions, and resource-level authorization have been validated.**

The following remain important verification points:

- Node Google sign-in succeeds with an account in one configured domain and returns to the registered callback URL.
- Better Auth sessions are persisted, expire, and are revoked on sign-out.
- Invalid, expired, incorrectly targeted, or unverified tokens are rejected.
- Accounts outside all configured domains, including lookalikes and subdomains, are rejected.
- Teachers cannot read or modify groups or projects assigned to another teacher, and a verified email match alone does not establish teacher access.
- The single database account can perform application and migration operations; keep its PostgreSQL service private and its password protected.

## 4. Secure Configuration and Operations

- For an empty installation, temporarily set `AUTH_BOOTSTRAP_PASSWORD` in the private `.env`; run `npm run admin:bootstrap -w @cntxt/api -- <email> <name>`. The one-time CLI derives the initial exact allowlisted domain from the administrator's bootstrap email and has no public HTTP equivalent.
- Configure Google Client ID/Secret and allowed domains in **Servidor → Autenticación**; configure the public URL and exact origins in **Servidor → HTTP**. Register the calculated callback URI in Google Cloud Console; changes apply to new requests without an API restart. Google OAuth cannot be enabled without credentials and at least one exact allowed domain.
- Keep `DATABASE_URL` pointed at the intended application database. Docker Compose uses that same URL for its one-shot application and Better Auth migrations and the API; source deployments use it for the explicit schema commands as well. Integration setup uses one isolated `AUTH_TEST_DATABASE_URL` for migrations and API tests.
- Grant or revoke academic-admin access only with verified Better Auth user IDs. The explicit CLI requires `DATABASE_URL` and does not load `.env` or infer authority from email:

```bash
DATABASE_URL="$DATABASE_URL" npm run admin:access -w @cntxt/api -- grant <target-user-id> <operator-user-id>
DATABASE_URL="$DATABASE_URL" npm run admin:access -w @cntxt/api -- revoke <target-user-id> <operator-user-id>
```

- Link a teacher to an already verified Better Auth account in the admin workspace. Review the teacher and account IDs before confirming; links are unique and audited.
- Never commit private keys, service-account credentials, or access tokens to the repository.
- Never include server-side secrets in the frontend bundle.
- Docker generates the Better Auth secret once in the persistent `cntxt-auth-secret` volume, outside PostgreSQL. The API and first-admin bootstrap share it. Back up and restore the secret volume with the database; losing it invalidates sessions and prevents decryption of stored OAuth credentials. Source deployments must supply `BETTER_AUTH_SECRET` or protect a persisted `CNTXT_AUTH_SECRET_FILE`.
- Database migrations use a PostgreSQL advisory lock and run once in the deployment migration service, not on HTTP requests or API startup.

Environment-specific settings must be configured and verified independently. A successful staging login does not, by itself, establish that production authentication or authorization is correctly configured.

## 5. Related Documentation

- `DEPLOYMENT.md` — deployment configuration, database permissions, migrations, and known operational issues.
- [TESTING.md](TESTING.md) — required authentication, authorization, integration, and manual tests.
- [BUSINESS_RULES.md](BUSINESS_RULES.md) — domain rules governing groups, enrollments, and classroom projects.
