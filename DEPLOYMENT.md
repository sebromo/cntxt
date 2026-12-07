# CNTXT Deployment

CNTXT is a single-instance, self-hosted application. The default Docker
deployment uses one PostgreSQL database (`cntxt`), one database account
(`cntxt`), and one connection URL (`DATABASE_URL`) shared by the API and its
one-shot migration service. PostgreSQL 19 is the required database major
version. The self-contained Compose deployment builds a hardened image from
the official `postgres:19.0-alpine3.24` image, pinned to
`sha256:cac45fb483caee3668946088a1c0532db89d5285c28dbfeac889b4068296e06f`.
The build pins available Alpine security-fixed package revisions and replaces
the embedded Go-based `gosu` binary with Alpine's `su-exec` compatibility
command. A clean final stage copies the updated base filesystem so the
replaced Go binary is absent from the image layers scanned by Trivy.
PostgreSQL itself, its entrypoint, and its data format are unchanged.

The supported Node.js, PostgreSQL, Docker/Compose, and browser versions, plus
the controlled dependency-update procedure, are documented in
[Runtime and Dependency Management](docs/development/dependency-management.md).

## Standard Docker installation

Requirements: Docker Engine, Docker Compose v2, and the Docker Buildx/BuildKit
plugin (the production Dockerfiles use BuildKit dependency-cache mounts).

```bash
cp .env.example .env
# Edit the required settings.
docker compose up --build -d
```

The Dockerfiles pin maintained Node.js and Nginx base images by digest. The API
runtime upgrades only the six explicitly pinned Debian security packages listed
in its Dockerfile; it does not run an OS-wide upgrade. This keeps the API image
patched while the official Node 26 Bookworm slim image has not yet incorporated
those Debian security updates. To apply a newer base-image security release,
review the official image and update its digest in the Dockerfiles, then rebuild
with `docker compose build --pull` before starting the stack. BuildKit caches npm
downloads and reuses dependency layers when only source files change.

Both Compose deployments build the shared `cntxt-app:local` image only from
the API service. The one-shot migration and administrator-bootstrap services
reuse that local image and never pull the tag from a registry. PostgreSQL keeps
its pinned official image as a build stage, then copies the updated filesystem
into the clean final image. This full-filesystem copy is cached when the base
image and package updates are unchanged; it prevents removed files from
remaining in the final image history.

Set these values in `.env`:

| Variable                                                                     | Meaning                                                                                                      |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `POSTGRES_DB`                                                                | Database initialized by the official PostgreSQL image. Use `cntxt`.                                          |
| `POSTGRES_USER`                                                              | Initial database owner and the sole CNTXT account. Use `cntxt`.                                              |
| `POSTGRES_PASSWORD`                                                          | Password for that account. Choose a strong random value.                                                     |
| `DATABASE_URL`                                                               | PostgreSQL URL used by both migrations and the API. Inside Compose, the host is `db` and the port is `5432`. |
| Use the same database name, user, and password in `DATABASE_URL`. URL-encode |
| reserved characters in its username or password. The example uses a          |
| URL-safe password placeholder; replace it in both settings.                  |

The official PostgreSQL image creates the `cntxt` database and account on
first initialization, with UTF-8 encoding; the account owns the database and
can create or change CNTXT's schema objects and migration metadata. No extra
database, application role, migration role, or bootstrap account is created.
The official image marks `POSTGRES_USER` as a PostgreSQL superuser; in this
single-account design that is the same `cntxt` account used by CNTXT, not a
separate bootstrap login. Keep PostgreSQL private to the Compose network and
protect its password accordingly.
The database has a private Compose-network address; PostgreSQL has no host
port published.

The `cntxt-postgres` named volume preserves PostgreSQL data, `cntxt-branding`
preserves uploaded site branding, and `cntxt-auth-secret` preserves the
generated Better Auth signing/encryption secret. `docker compose down`
preserves these volumes. Never use `docker compose down -v` unless you
intentionally want to delete all three.

The PostgreSQL 19 volume is mounted at `/var/lib/postgresql`; the image's
`PGDATA` is `/var/lib/postgresql/19/docker`. This is the official image layout
for PostgreSQL 18 and later. A new empty `cntxt-postgres` volume initializes a
fresh PostgreSQL 19 cluster and database. The one-shot deployment migration
service then applies CNTXT's existing application SQL migrations and Better
Auth schema migrations using the configured `DATABASE_URL`. CNTXT has no
automatic major-version data migration. Before initialization, the image
checks the mounted PostgreSQL data root for a cluster outside the configured
PostgreSQL 19 data directory and refuses to start if one is found. In
particular, a volume containing a cluster from another major version is never
silently paired with a new empty PostgreSQL 19 cluster. Preserve that volume
and migrate deliberately: take and verify a logical backup with tools
compatible with the source database, then restore it into a new PostgreSQL 19
volume using PostgreSQL 19-compatible restore tools. Do not mount the other
cluster directory as PostgreSQL 19 `PGDATA`.
The API and both migration entry points also reject any database whose server
major version is not 19, including externally managed PostgreSQL instances.

On first API startup, CNTXT atomically generates a cryptographically random
Better Auth secret in `cntxt-auth-secret`. API and bootstrap processes share
this volume; the secret is not stored in PostgreSQL or exposed through the
Server interface. Back up and restore this volume with the database. Existing
deployments may keep their current `BETTER_AUTH_SECRET` in private `.env` for
the first upgrade startup; it is copied to the persistent volume if that
volume has no secret yet. Once present, the persisted secret is authoritative:
changing or removing `BETTER_AUTH_SECRET` does not rotate it. Secret rotation
is not automated; plan for its session and saved OAuth credential effects
before replacing the persisted value.

PostgreSQL initialization variables are read only when the data directory is
empty. Changing `POSTGRES_DB`, `POSTGRES_USER`, or `POSTGRES_PASSWORD` after
the volume has been created does not rename the database, change its stored
credentials, or rerun initialization. Keep those values aligned with the
existing database when editing `.env`; a password rotation must also be
applied to PostgreSQL itself.

## Migrations and upgrades

Versioned application migrations live in
`packages/backend/src/db/migrations/`; Better Auth manages its versioned
schema through its existing migration framework. At deployment, Compose waits
for PostgreSQL's health check, then runs the one-shot `migrate` service. Both
migration mechanisms use `DATABASE_URL` and a PostgreSQL advisory lock. The
API and frontend start only after migrations complete successfully. A
migration error is reported by the `migrate` service and prevents API startup.
Migrations are not run from HTTP requests or by each API replica.

To deploy a newer application version, update the checkout/image and run:

```bash
docker compose up --build -d
docker compose ps --all
docker compose logs --tail=100 migrate api
```

The migration ledger records applied versions and checksums, so an upgrade
applies only pending migrations and detects edits to already-applied files.
Do not edit or remove applied migrations. Regular restarts of the API do not
run the migration job.

Useful operational checks:

```bash
docker compose ps --all
docker compose logs --tail=100 db migrate api web
curl --fail http://localhost:3000/health
```

The API and web ports bind to loopback by default. A Cloudflare Tunnel can
forward the public hostname to `http://localhost:8080`; do not publish
PostgreSQL or expose the VM's application ports directly. The initial
authentication URL is `http://localhost:8080`. Sign in from the host or a
local tunnel first, then set the final browser-facing URL and allowed origins
in **Servidor → HTTP** before using the public hostname.

## First administrator and Google sign-in

Creating the database does not create an administrator or load institutional
records. To create the initial password administrator, temporarily set
`AUTH_BOOTSTRAP_PASSWORD` in `.env` and run:

```bash
docker compose --profile admin-bootstrap run --rm admin-bootstrap \
  admin@institution.edu "CNTXT Administrator"
```

The one-time bootstrap derives the initial exact allowed email domain from
the administrator identity. No `GOOGLE_ALLOWED_DOMAINS` setting or
institutional-domain placeholder is required. Remove the temporary password
from `.env` after bootstrap. Configure the final URL, allowed domains, and
Google OAuth later through **Servidor**. Google OAuth remains disabled until
an administrator configures a valid client and allowed domain. Its client
secret is encrypted in PostgreSQL using an HKDF-SHA-256 key derived from the
persisted Better Auth secret.

For an existing installation with credentials encrypted by the previous
standalone key, temporarily set `LEGACY_AUTH_SETTINGS_ENCRYPTION_KEY` to the
old 32-byte hexadecimal key. After startup, save the OAuth settings to
re-encrypt the stored credential with the derived key, then remove the legacy
setting. Fresh installations do not need a separate encryption key.

## Externally managed PostgreSQL

Use `docker-compose.external.yml` when PostgreSQL is managed separately.
Externally managed PostgreSQL 19.x is required and supported; the server must
be reachable from the Compose network. Set the same `DATABASE_URL` for the
migration and API services. From inside the container, `localhost` refers to
the container; use a hostname reachable from the Compose network (on Linux,
`host.docker.internal` is mapped to the host gateway). The configured
database account must own the CNTXT database/schema or have equivalent
schema-creation and DDL privileges. Protect the database with a private
network and firewall; never expose its port publicly.

```bash
docker compose --file docker-compose.external.yml up --build -d
docker compose --file docker-compose.external.yml ps --all
docker compose --file docker-compose.external.yml logs --tail=100 migrate api
```

The external mode does not initialize PostgreSQL or alter another service's
database. Ensure `DATABASE_URL` targets a database dedicated to CNTXT.

## Source development

Install Node.js 26.x and its bundled npm, set `DATABASE_URL` to a reachable PostgreSQL 19
database (use `localhost` when Node runs on the host), and provide
`BETTER_AUTH_SECRET` or configure `CNTXT_AUTH_SECRET_FILE` to persist one
outside the database. Development uses a fixed local-only secret when neither
is supplied. Then run:

```bash
npm ci
npm run db:migrate -w @cntxt/api
npm run db:migrate-auth -w @cntxt/api
npm run dev
```

Both migration commands use the same `DATABASE_URL` as the API. Run them
explicitly in source development; production Compose runs them as a deployment
job.

## Backups and restore

Follow [Database Backup and Restore Verification](docs/operations/backup-restore.md)
for logical backup and isolated restore checks. Never use production or
institutional data in automated tests. The repository does not choose a
backup destination, encryption system, retention period, or recovery
objective; operators must configure off-host protected storage.
