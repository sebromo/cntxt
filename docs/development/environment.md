# Environment Variables

Values below are references, not defaults for production. Keep `.env`, URLs,
passwords, OAuth client secrets, and encryption keys out of Git and browser
builds.

| Variable                                                                     | Consumer                                       | Purpose                                                               |
| ---------------------------------------------------------------------------- | ---------------------------------------------- | --------------------------------------------------------------------- |
| `DATABASE_URL`                                                               | API and provisioning CLIs                      | CNTXT PostgreSQL URL using the restricted runtime role                |
| `MIGRATION_DATABASE_URL`                                                     | One-shot migrator and explicit migration CLIs  | Same database as `DATABASE_URL`, using the separate schema-owner role |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`                          | Local PostgreSQL container                     | Bootstrap administrator for first initialization; not the API role    |
| `CNTXT_DB_NAME`                                                              | Local PostgreSQL/Compose                       | Dedicated CNTXT database name                                         |
| `CNTXT_MIGRATOR_USER`, `CNTXT_MIGRATOR_PASSWORD`                             | PostgreSQL initialization and migrator service | Restricted schema-owner credentials                                   |
| `CNTXT_APP_USER`, `CNTXT_APP_PASSWORD`                                       | PostgreSQL initialization and runtime services | Restricted runtime credentials                                        |
| `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET`                                      | API and migrator                               | Canonical authentication URL and session-signing secret               |
| `AUTH_SETTINGS_ENCRYPTION_KEY`                                               | API                                            | Encryption key for stored OAuth client secrets                        |
| `GOOGLE_ALLOWED_DOMAINS`                                                     | API and first-admin bootstrap                  | Exact allowed institutional email domains                             |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`                                   | API                                            | Optional server-side Google OAuth credentials                         |
| `AUTH_MODE`                                                                  | API                                            | `password`, `google`, or `both`; public signup remains disabled       |
| `ALLOWED_ORIGIN`                                                             | API                                            | Comma-separated exact browser origins for local development           |
| `COMPOSE_PUBLIC_ORIGIN`                                                      | Compose                                        | Browser-visible canonical origin used for auth settings               |
| `TRUST_PROXY`                                                                | API                                            | Express trusted-proxy policy; configure for the real network path     |
| `HOST`, `PORT`, `WEB_PORT`                                                   | API/Compose                                    | Bind address and loopback-published ports                             |
| `LOG_LEVEL`, `JSON_BODY_LIMIT`, `DATABASE_POOL_MAX`                          | API                                            | Operational logging, request limit, and pool sizing                   |
| `PERIODO_MATRICULAS`, `PERIODO_OPERATIVO`                                    | API                                            | Current academic and operational period identifiers                   |
| `AUTH_BOOTSTRAP_PASSWORD`                                                    | One-shot admin bootstrap                       | Temporary first-admin password; remove after use                      |
| `AUTH_TEST_DATABASE_URL`, `AUTH_TEST_MIGRATION_DATABASE_URL`                 | Explicit API integration setup                 | Separate roles for a disposable database with `test` in its name      |
| `CNTXT_IMPORT_TEST_DATABASE_URL`, `CNTXT_IMPORT_TEST_MIGRATION_DATABASE_URL` | `npm run test:integration`                     | Separate roles for a dedicated academic-import test database          |
| `VITE_API_BASE_URL`                                                          | Optional local web development                 | API URL override; leave unset for same-origin `/api` requests         |

For external PostgreSQL on Linux, container URLs must use a host reachable from
inside the container. `host.docker.internal` is mapped to the host gateway by
the external Compose file; `localhost` inside a container is not the host.
Prefer a private interface and database firewall allowlist; do not expose
PostgreSQL to the public internet.
