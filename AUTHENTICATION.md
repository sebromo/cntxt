# CNTXT — Authentication and Authorization

This document describes the intended authentication and authorization mechanisms for CNTXT and identifies the validation required before production use.

## 1. Authentication

- The frontend uses Google Identity Services and sends the Google ID token to the Worker as a Bearer token.
- The Worker validates the token's signature using Google's JWKS, issuer, audience, expiration, `email_verified` claim, and configured institutional domain (`pascualbravo.edu.co`).
- The authenticated identity is derived exclusively from verified token claims. The server must not trust an email address supplied independently by the client.
- `GET /api/auth/me` requires the same authentication.
- Administrative data from Google Sheets is accessed using a service account configured as a Worker secret. Its credentials must never be exposed to the browser.

## 2. Resource-Level Authorization

- The application context must list only active groups assigned to the authenticated teacher's email for the configured academic period.
- Reading enrollment data or a project requires verification of the teacher–group assignment in PostgreSQL.
- Saving a project must repeat the same authorization check within the database transaction.
- Integration-course searches must return only the fields required to identify groups and teachers.

Authorization must be enforced server-side for every relevant endpoint. Hiding data or restricting navigation in the frontend is not sufficient.

## 3. Validation Status

The authentication and authorization logic is implemented in the Worker, but it still requires testing with the institutional OAuth client and an appropriately configured environment.

Hyperdrive connectivity to PostgreSQL was previously verified. However, the application encountered insufficient database-role permissions during schema setup. A successful database connection does not establish that migrations, authorization checks, or application workflows function correctly.

**Do not deploy to production until authentication, database permissions, and resource-level authorization have been validated.**

The following remain important verification points:

- Google sign-in succeeds with an authorized institutional account.
- Invalid, expired, incorrectly targeted, or unverified tokens are rejected.
- Accounts outside the configured institutional domain are rejected.
- Teachers cannot read or modify groups or projects assigned to other teachers.
- Database permissions support the required application operations without granting unnecessary privileges.
- The deployed Worker and frontend use compatible configurations.

## 4. Secure Configuration and Operations

- Configure `GOOGLE_CLIENT_ID`, authorized origins, and required secrets in the appropriate Cloudflare environment.
- Never commit private keys, service-account credentials, or access tokens to the repository.
- Never include server-side secrets in the frontend bundle.
- Apply the principle of least privilege to both the Google Sheets service account and the PostgreSQL `app_user` role.
- Database migration operations require the additional `ENVIRONMENT=migration` setting and a short-lived secret, as specified by the migration mechanism.

Environment-specific settings must be configured and verified independently. A successful staging login does not, by itself, establish that production authentication or authorization is correctly configured.

## 5. Related Documentation

- `DEPLOYMENT.md` — deployment configuration, database permissions, migrations, and known operational issues.
- `testing.md` — required authentication, authorization, integration, and manual tests.
- `businessrules.md` — domain rules governing groups, enrollments, and classroom projects.