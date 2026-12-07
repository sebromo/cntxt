# Environment Configuration

The installer generates the production `.env` from the operator's answers.
The root `.env.example` remains a reference for source development and manual
recovery. Keep `.env`, connection URLs, passwords, OAuth client secrets, and
auth secrets out of Git and browser builds.

CNTXT requires PostgreSQL 19 for development and deployment. The standard
Compose service uses the official `postgres:19.0-alpine3.24` image with the
PostgreSQL 19 data directory `/var/lib/postgresql/19/docker`.

| Variable                                                           | Consumer                               | Purpose                                                                                                      |
| ------------------------------------------------------------------ | -------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `POSTGRES_DB`                                                      | Default Compose PostgreSQL service     | Database initialized on an empty data volume; use `cntxt`.                                                   |
| `POSTGRES_USER`                                                    | Default Compose PostgreSQL service     | Single CNTXT database account and owner; use `cntxt`.                                                        |
| `POSTGRES_PASSWORD`                                                | Default Compose PostgreSQL service     | Password for the CNTXT account.                                                                              |
| `DATABASE_URL`                                                     | Migrations, API, and provisioning CLIs | The single PostgreSQL connection URL. Compose uses hostname `db` and port `5432`.                            |
| `PUBLIC_URL`                                                       | Installer, API, admin bootstrap        | Canonical public origin; seeds database auth URL and browser origin only when no saved settings exist.       |
| `AUTH_BOOTSTRAP_PASSWORD`                                          | One-time admin bootstrap               | Temporary first-admin password; installer supplies it only to the bootstrap process, not `.env`.             |
| `BETTER_AUTH_SECRET`                                               | API/bootstrap, optional compatibility  | Existing stable secret used to seed `cntxt-auth-secret`; new Compose installations generate and persist it.  |
| `LEGACY_AUTH_SETTINGS_ENCRYPTION_KEY`                              | API, only during legacy transition     | Optional previous 32-byte hex key for decrypting old OAuth ciphertext; remove after saving settings again.   |
| `AUTH_MODE`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`            | API configuration                      | `AUTH_MODE` is a fallback; normal Compose auth preferences are managed in **Servidor**.                      |
| `ALLOWED_ORIGIN`, `BETTER_AUTH_URL`                                | API                                    | Legacy/source-development fallback when `PUBLIC_URL` is unset; saved database settings remain authoritative. |
| `CNTXT_AUTH_SECRET_FILE`                                           | API/bootstrap                          | Optional protected file path for source deployments; Compose sets it inside the persistent secret volume.    |
| `TRUST_PROXY`, `LOG_LEVEL`, `JSON_BODY_LIMIT`, `DATABASE_POOL_MAX` | API                                    | Proxy trust, logging, request size, and pool sizing.                                                         |
| `PORT`, `WEB_PORT`                                                 | Compose                                | Loopback-published API and frontend ports.                                                                   |
| `PERIODO_MATRICULAS`, `PERIODO_OPERATIVO`                          | API                                    | Academic and operational period identifiers.                                                                 |
| `AUTH_TEST_DATABASE_URL`                                           | API integration tests                  | One isolated PostgreSQL test database; used for migrations and test API access.                              |
| `CNTXT_IMPORT_TEST_DATABASE_URL`                                   | Academic-import integration tests      | One dedicated PostgreSQL database whose name includes `test`.                                                |
| `VITE_API_BASE_URL`                                                | Optional local web development         | API URL override; leave unset for same-origin `/api` requests.                                               |

The URL credentials must match `POSTGRES_USER` and `POSTGRES_PASSWORD`.
URL-encode reserved characters in credentials. The example uses Compose's
internal hostname `db`; when running Node directly on the host, use a
host-reachable address such as `localhost`.

The official PostgreSQL image uses `POSTGRES_DB`, `POSTGRES_USER`, and
`POSTGRES_PASSWORD` only on the first initialization of an empty data
directory. Updating those variables does not change a database or credentials
in an existing persistent volume.

On startup, an existing database-managed `auth_base_url` and
`allowed_origins` take precedence over `PUBLIC_URL` and legacy URL variables.
Environment configuration seeds the settings row only once; it is not
silently copied over settings changed through **Servidor**. The installer
changes the saved canonical URL through the validated OAuth settings service
and derives the trusted browser origin from the same URL. It does not change
the allowed email domains.

For external PostgreSQL on Linux, container URLs must use a host reachable
from inside the container. `host.docker.internal` is mapped to the host
gateway by the external Compose file; `localhost` inside a container is not
the host. Prefer a private interface and database firewall allowlist; do not
expose PostgreSQL to the public internet.
