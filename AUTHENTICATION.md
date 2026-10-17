# CNTXT — Authentication and Authorization

This document describes the authentication and authorization mechanisms for the Node API and the retained Worker, and identifies the validation required before production use.

## 1. Authentication

- The Node frontend uses Better Auth sessions stored with users and accounts in PostgreSQL under the `cntxt` schema. `AUTH_MODE` accepts `password`, `google`, or `both`; the last mode presents both sign-in methods for a single account.
- Better Auth requires a verified Google email from the exact configured institutional domain (`pascualbravo.edu.co`). The Google Workspace `hd` claim is enforced, and the user validation hook checks the fresh OAuth identity on sign-in.
- Public password sign-up is disabled. An administrator provisions credentials through `npm run auth:provision -w @cntxt/api`; the command requires an active teacher email already present in `cntxt.teachers`, and adds password access to that same Better Auth identity if it already exists.
- The institutional email is verified contact metadata, not an authorization key. Administrators explicitly link a Better Auth user ID and provider subject to a teacher ID; email matching never auto-claims an academic identity.
- Google implicit sign-up is disabled. A verified institutional Google account may link to the pre-provisioned Better Auth user with the same email; a different or unverified email is rejected.
- `AUTH_MODE=password` does not require Google credentials. `AUTH_MODE=both` requires the Google client ID and secret. `VITE_AUTH_MODE` only selects which controls are shown; it cannot enable a method the server has not configured.
- The API accepts Better Auth's HttpOnly, SameSite=Lax session cookie; cookies are Secure when `BETTER_AUTH_URL` uses HTTPS. The API rechecks the persisted user's verified email and domain before creating the trusted identity passed to the shared route handler.
- The Node browser client does not store or send identity tokens. It uses the Better Auth session and sends cookies with API requests.
- The retained Worker continues to validate Google ID tokens from Bearer headers using Google's JWKS, issuer, audience, expiration, `email_verified` claim, and configured institutional domain. Do not remove this path until Worker cutover is complete.
- The Worker `GET /api/auth/me` endpoint remains available during transition; Node exposes Better Auth session endpoints under `/api/auth/*`.
- The legacy Sheets migration reader uses server-side service-account credentials only when an operator invokes its protected migration action. Those credentials must never be exposed to the browser.

## 2. Resource-Level Authorization

- The application context must list only active groups assigned to the teacher explicitly linked to the authenticated Better Auth user ID or verified Google issuer/subject for the configured academic period.
- Reading enrollment data or a project requires verification of the teacher–group assignment in PostgreSQL.
- Saving a project must repeat the same authorization check within the database transaction.
- Integration-course searches must return only the fields required to identify groups and teachers.
- Curricula and integration-course searches are shared read-only resources for authenticated teachers in the current API. Group enrollment and project records remain teacher-scoped.

Authorization must be enforced server-side for every relevant endpoint. Hiding data or restricting navigation in the frontend is not sufficient.

## 3. Validation Status

Automated tests cover institutional-domain validation, auth-mode configuration, and the Node/Worker auth boundary. An opt-in PostgreSQL integration test exercises Better Auth sign-in, session persistence/expiry/revocation, and cross-teacher resource access on `AUTH_TEST_DATABASE_URL`. The real Google redirect/callback remains an optional integration check requiring the operator's Google client secret and an authorized callback URI. The retained Worker path still requires validation with its configured OAuth audience.

Local session checks do not establish that production database permissions, OAuth settings, resource authorization, or application workflows are correctly configured.

**Do not deploy to production until authentication, database permissions, and resource-level authorization have been validated.**

The following remain important verification points:

- Node Google sign-in succeeds with an authorized institutional account and returns to the configured frontend callback URL.
- Better Auth sessions are persisted, expire, and are revoked on sign-out.
- Invalid, expired, incorrectly targeted, or unverified tokens are rejected.
- Accounts outside the configured institutional domain are rejected.
- Teachers cannot read or modify groups or projects assigned to another teacher, and a verified email match alone does not establish teacher access.
- Database permissions support the required application operations without granting unnecessary privileges.
- The deployed Worker and frontend use compatible configurations.

## 4. Secure Configuration and Operations

- For password access, set `AUTH_MODE=password`; no Google credentials are required. Temporarily set `AUTH_PROVISION_PASSWORD` in the untracked root `.env`, then provision an active teacher with `NODE_ENV=development npm run auth:provision -w @cntxt/api -- <email> <name>` and remove the temporary value afterward.
- To offer both methods, set `AUTH_MODE=both` and `VITE_AUTH_MODE=both`, configure server-side Google credentials, and register the API callback URL. The frontend flag only selects the UI; all authentication decisions remain server-side.
- Keep `DATABASE_URL` pointed at the intended application database for both methods. Use `MIGRATION_DATABASE_URL` only for explicit schema commands. Integration setup uses `AUTH_TEST_MIGRATION_DATABASE_URL` and runs API tests with `AUTH_TEST_DATABASE_URL`, on the same isolated database but with different roles.
- Grant or revoke academic-admin access only with verified Better Auth user IDs. The explicit CLI requires `MIGRATION_DATABASE_URL` and does not load `.env` or infer authority from email:

```bash
MIGRATION_DATABASE_URL="$MIGRATION_DATABASE_URL" npm run admin:access -w @cntxt/api -- grant <target-user-id> <operator-user-id>
MIGRATION_DATABASE_URL="$MIGRATION_DATABASE_URL" npm run admin:access -w @cntxt/api -- revoke <target-user-id> <operator-user-id>
```

- Link a teacher to an already verified Better Auth account in the admin workspace. Review the teacher and account IDs before confirming; links are unique and audited.
- For the retained Worker, configure `GOOGLE_CLIENT_ID`, authorized origins, and required secrets in the appropriate Cloudflare environment.
- Never commit private keys, service-account credentials, or access tokens to the repository.
- Never include server-side secrets in the frontend bundle.
- Apply least privilege to any migration-only Google Sheets service account and PostgreSQL runtime role. Only the separate migrator role receives schema DDL permissions.
- Database migration operations require the additional `ENVIRONMENT=migration` setting and a short-lived secret, as specified by the migration mechanism.

Environment-specific settings must be configured and verified independently. A successful staging login does not, by itself, establish that production authentication or authorization is correctly configured.

## 5. Related Documentation

- `DEPLOYMENT.md` — deployment configuration, database permissions, migrations, and known operational issues.
- `testing.md` — required authentication, authorization, integration, and manual tests.
- `businessrules.md` — domain rules governing groups, enrollments, and classroom projects.
- `MIGRATION_STATUS.md` — current migration evidence and cutover gates.
