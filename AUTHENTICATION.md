# CNTXT — Authentication and Authorization

This document describes the authentication and authorization mechanisms for the Node API and the retained Worker, and identifies the validation required before production use.

## 1. Authentication

- The Node frontend uses Better Auth sessions stored with users and accounts in PostgreSQL under the `cntxt` schema. An installation settings row controls password/Google login, canonical URL, frontend origins, and allowed email domains; new settings activate in-process without rebuilding the frontend or restarting the API.
- Google sign-in requires a verified email whose domain exactly matches one of the configured domains. Google's `hd` parameter is only a hint; CNTXT enforces the allowlist server-side both during OAuth and on API sessions.
- Public password sign-up is disabled. The one-time `admin:bootstrap` CLI creates the first administrator without requiring an active teacher row. The `auth:provision` CLI remains available for active teachers; neither command creates teacher identity links.
- The institutional email is verified contact metadata, not an authorization key. Administrators explicitly link a Better Auth user ID and provider subject to a teacher ID; email matching never auto-claims an academic identity.
- Google implicit sign-up is disabled. A verified institutional Google account may link to the pre-provisioned Better Auth user with the same email; a different or unverified email is rejected.
- The frontend reads enabled login methods from `/api/auth/options`; `VITE_AUTH_MODE` is no longer the source of truth. The Google Client Secret is encrypted in PostgreSQL with `AUTH_SETTINGS_ENCRYPTION_KEY`, never returned by the settings API, and never included in the frontend bundle.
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

Automated tests cover exact multi-domain matching, settings validation/encryption, versioned auth replacement, runtime login-option discovery, migration schema, and the Node/Worker auth boundary. An opt-in PostgreSQL integration test exercises Better Auth sign-in, session persistence/expiry/revocation, and cross-teacher resource access on `AUTH_TEST_DATABASE_URL`. A real Google redirect/callback remains a manual local integration check requiring a test OAuth client and registered callback. The retained Worker path still requires validation with its configured OAuth audience.

Local session checks do not establish that production database permissions, OAuth settings, resource authorization, or application workflows are correctly configured.

**Do not deploy to production until authentication, database permissions, and resource-level authorization have been validated.**

The following remain important verification points:

- Node Google sign-in succeeds with an account in one configured domain and returns to the registered callback URL.
- Better Auth sessions are persisted, expire, and are revoked on sign-out.
- Invalid, expired, incorrectly targeted, or unverified tokens are rejected.
- Accounts outside all configured domains, including lookalikes and subdomains, are rejected.
- Teachers cannot read or modify groups or projects assigned to another teacher, and a verified email match alone does not establish teacher access.
- Database permissions support the required application operations without granting unnecessary privileges.
- The deployed Worker and frontend use compatible configurations.

## 4. Secure Configuration and Operations

- For an empty installation, set `GOOGLE_ALLOWED_DOMAINS` to the initial admin domain and temporarily set `AUTH_BOOTSTRAP_PASSWORD` in the private `.env`; run `npm run admin:bootstrap -w @cntxt/api -- <email> <name>`. The CLI is one-time and has no public HTTP equivalent.
- Configure Google Client ID/Secret, URL, exact origins, and one or more allowed domains from **Administration → Autenticación**. Register the calculated callback URI in Google Cloud Console; changes apply to new requests without an API restart.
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
- `AUTH_SETTINGS_ENCRYPTION_KEY` must be a stable 32-byte hex key. Preserve a protected backup; losing it makes the saved Google Client Secret unreadable.
- Apply least privilege to any migration-only Google Sheets service account and PostgreSQL runtime role. Only the separate migrator role receives schema DDL permissions.
- Database migration operations require the additional `ENVIRONMENT=migration` setting and a short-lived secret, as specified by the migration mechanism.

Environment-specific settings must be configured and verified independently. A successful staging login does not, by itself, establish that production authentication or authorization is correctly configured.

## 5. Related Documentation

- `DEPLOYMENT.md` — deployment configuration, database permissions, migrations, and known operational issues.
- [TESTING.md](TESTING.md) — required authentication, authorization, integration, and manual tests.
- [BUSINESS_RULES.md](BUSINESS_RULES.md) — domain rules governing groups, enrollments, and classroom projects.
