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
Run the shell commands in this guide from the repository root unless a
command says otherwise.

The supported Node.js, PostgreSQL, Docker/Compose, and browser versions, plus
the controlled dependency-update procedure, are documented in
[Runtime and Dependency Management](../development/dependency-management.md).

## Standard Docker installation

Requirements: Docker Engine, Docker Compose v2, Docker Buildx/BuildKit, and
OpenSSL. Run the guided installer for a fresh deployment:

```bash
git clone <repository-url> CNTXT
cd CNTXT
./install.sh
```

The installer distinguishes fresh, interrupted, and completed installations.
An interrupted installation can be resumed with `./install.sh install`; the
original `.env`, generated credentials, and existing volumes are preserved.
Before resuming, it inspects the database and migration ledger, applies only
pending migrations, and skips initial administrator bootstrap if an
administrator already exists. The fresh-install wizard defaults to PostgreSQL
managed by CNTXT. Choose the existing PostgreSQL option to enter an external
connection URL; terminal input is hidden. The installer checks connectivity,
requires PostgreSQL 19.x, and refuses databases containing CNTXT state or
existing user objects.
In the interactive wizard, press Enter to use `http://localhost:8080` as the
initial public URL, `CNTXT Administrator` as the display name, or the
recommended CNTXT-managed PostgreSQL option. Use the actual HTTPS public URL
for a public deployment. The administrator email and password remain required
and have no defaults.

The selected Compose mode and database URL are persisted in the permission-
restricted `.env` file. Subsequent `./install.sh` commands automatically use
that mode, including `update`, `status`, and `restart`; no Compose environment
variable needs to be remembered. Legacy `.env` files are identified from their
internal PostgreSQL credentials or external `DATABASE_URL`. An explicit
`CNTXT_COMPOSE_FILE` that conflicts with the saved installation is rejected.
Incomplete, ambiguous, or invalid saved database settings fail closed rather
than falling back to an internal default or an ambient database URL. When
selecting a nonstandard environment filename, set `CNTXT_ENV_FILE`; do not
copy credentials into command-line arguments. The external database check runs
in a temporary Compose container and does not modify the external server.

The Dockerfiles pin Node.js and Nginx base images by digest. The API runtime
upgrades six explicitly pinned Debian security packages instead of running an
OS-wide upgrade; the Dockerfile is the source of truth for their versions. For
a base-image security update, review the upstream release, update the digest
and package pins, then rebuild with `docker compose build --pull` before
starting the stack. BuildKit caches npm downloads and reuses dependency layers
when only source files change.

Both Compose deployments build the shared `cntxt-app:local` image only from
the API service. The one-shot migration and administrator-bootstrap services
reuse that local image and never pull the tag from a registry. PostgreSQL keeps
its pinned official image as a build stage, then copies the updated filesystem
into the clean final image. This full-filesystem copy is cached when the base
image and package updates are unchanged; it prevents removed files from
remaining in the final image history.

Set these values in `.env`:

| Variable            | Meaning                                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------- |
| `POSTGRES_DB`       | Database initialized by the official PostgreSQL image. Use `cntxt`.                                     |
| `POSTGRES_USER`     | Initial database owner and the sole CNTXT account. Use `cntxt`.                                         |
| `POSTGRES_PASSWORD` | Installer-generated password for the single database account.                                           |
| `DATABASE_URL`      | Installer-generated PostgreSQL URL used by migrations and API; Compose uses hostname `db`, port `5432`. |
| `PUBLIC_URL`        | Canonical public application origin entered in the wizard; seeds authentication URL and browser origin. |

The installer generates the internal database password and writes `.env`
atomically with mode `0600`. Existing `.env` files are never overwritten.
`PUBLIC_URL` must be an HTTPS origin without a path; HTTP is accepted only for
loopback development. The generated Compose database password is URL-safe and
is used consistently in `POSTGRES_PASSWORD` and `DATABASE_URL`.

### Isolated preview deployments

Run installer-managed previews with a unique `CNTXT_PREVIEW_ID`:

```bash
CNTXT_PREVIEW_ID=ed1000afb2a2 ./install.sh install
```

The installer uses the Compose project name `cntxt-preview-ed1000afb2a2` for
that preview's detection and Compose operations. Docker Compose consequently
names its containers, named volumes, and networks in that project namespace.
Use the same identifier for every later installer command for that preview;
changing it makes Compose address a different set of resources. For direct
Compose operations, pass the corresponding project name on every command:

```bash
docker compose --project-name "cntxt-preview-${CNTXT_PREVIEW_ID}" up -d
```

Choose a unique, stable identifier for each preview. Normal installations keep
their existing project naming behavior, and installer detection checks only
the selected project's Compose label. Preview resources are not removed or
changed by normal-install detection.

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
service creates the `cntxt` schema, applies Better Auth schema migrations, then
applies CNTXT's existing application SQL migrations using the configured
`DATABASE_URL`. Application migrations depend on the Better Auth user table
for role restoration and normalized account-email uniqueness. CNTXT has no
automatic major-version data migration. Before initialization, the image
checks the mounted PostgreSQL data root for a cluster outside the configured
PostgreSQL 19 data directory and refuses to start if one is found. In
particular, the scan excludes the configured `PGDATA` directory and all its
descendants, including PostgreSQL's internal `PG_VERSION` markers under
database directories. A volume containing a cluster from another major
version is never silently paired with a new empty PostgreSQL 19 cluster.
Preserve that volume and migrate deliberately: take and verify a logical
backup with tools compatible with the source database, then restore it into a
new PostgreSQL 19 volume using PostgreSQL 19-compatible restore tools. Do not
mount the other cluster directory as PostgreSQL 19 `PGDATA`.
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
for PostgreSQL's health check, then runs the one-shot `migrate` service.
Better Auth migrations run before application SQL migrations because the
application migration history references `cntxt."user"`. Both migration
mechanisms use `DATABASE_URL` and a PostgreSQL advisory lock. The
API and frontend start only after migrations complete successfully. A
migration error is reported by the `migrate` service and prevents API startup.
Migrations are not run from HTTP requests or by each API replica.

To upgrade an existing installation, preserve its `.env` and volumes, update
the checkout, and invoke the installer:

```bash
git pull
./install.sh
```

The management menu's **Update application** operation builds images, applies
pending migrations, restarts the required services, and checks health. It
never invokes initial administrator bootstrap. The explicit equivalent is
`./install.sh update`; the saved database mode is selected automatically.
Migration, build, and health failures leave `.env` and volumes intact for
investigation and retry; no automatic rollback or data deletion is attempted.

The migration ledger records applied versions, names, and checksums. Before
applying pending migrations, the runner verifies that the ledger is a
contiguous prefix of known migrations and that recorded names and checksums
match; an inconsistent ledger fails closed for operator investigation. Do not
edit or remove applied migrations. Regular restarts of the API do not run the
migration job.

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

For operations through `install.sh`, the saved external database mode is
selected automatically:

```bash
./install.sh update
./install.sh status
./install.sh restart
```

Direct `docker compose` commands still require
`--file docker-compose.external.yml`.

## Management commands

The same entry point provides these operations; without an explicit operation,
`./install.sh` opens the fresh-install wizard, resumes an interrupted setup, or
opens the completed-installation management menu:

```bash
./install.sh admins       # Create, list, update, or deactivate administrators
./install.sh configure    # Change canonical URL through validated settings
./install.sh start
./install.sh stop
./install.sh restart
./install.sh status
./install.sh logs
```

Administrator identity changes and their audit records are committed together
in a PostgreSQL transaction; role changes use the application access-control
service. The service refuses to remove the last administrator. Only the global
administrator role is currently supported; privilege granularity is not exposed by this CLI. Changing the
canonical URL updates the database-managed auth base URL and derives its
browser origin, preserves allowed email domains and OAuth credentials, and
restarts the API after confirmation.

Environment values are seed configuration only: `PUBLIC_URL` initializes the
database-managed auth URL/origin when no settings row exists. Once initialized,
the database settings managed in **Servidor** are authoritative and are never
silently replaced by later `.env` edits. Legacy installations continue to use
their saved `auth_base_url` and `allowed_origins`; their first upgrade does not
rewrite those values.

Non-interactive administrator management uses the same service validations and
requires explicit confirmation. Set `CNTXT_OPERATOR_EMAIL` to an active
administrator, `CNTXT_CONFIRM=yes`, and `CNTXT_ADMIN_ACTION` to `1` (list), `2`
(create/grant), `3` (update), or `4` (deactivate), then run
`./install.sh admins`. Create/update use `CNTXT_ADMIN_EMAIL` and
`CNTXT_ADMIN_NAME`; creating a new password identity also requires
`CNTXT_NEW_ADMIN_PASSWORD`. Update/deactivate identify the current account
with `CNTXT_TARGET_EMAIL`. A configuration change uses
`CNTXT_OPERATOR_EMAIL`, `CNTXT_PUBLIC_URL`, and `CNTXT_CONFIRM=yes` with
`./install.sh configure`. Do not put password values in shell command text or
save them in `.env`; read them into environment variables without terminal
echo and unset them after use. An operator who is not a verified, active CNTXT
administrator receives a concise authorization error; interactive management
returns to the menu, while non-interactive commands fail with a nonzero status.
Other safely recoverable management-action failures also return to the
interactive menu with the original error visible; actions are not automatically
retried.

For automation, explicitly confirm a fresh install and provide the required
answers as environment variables:

```bash
export CNTXT_PUBLIC_URL=https://cntxt.example.org
export CNTXT_ADMIN_EMAIL=admin@institution.example
export CNTXT_ADMIN_NAME="CNTXT Administrator"
read -rs -p "Initial administrator password: " CNTXT_ADMIN_PASSWORD
printf '\n'
export CNTXT_ADMIN_PASSWORD CNTXT_INSTALL_CONFIRM=yes
./install.sh install
unset CNTXT_ADMIN_PASSWORD CNTXT_INSTALL_CONFIRM
```

Non-interactive upgrades use `./install.sh update`. The script requires the
existing `.env`; it never reruns administrator bootstrap. Non-interactive fresh
external installations additionally require
`CNTXT_COMPOSE_FILE=docker-compose.external.yml` and `CNTXT_DATABASE_URL`;
the URL is checked read-only before any configuration file is created.

## Source development

For source-development setup and explicit migration commands, see the root
[Development from Source](../../README.md#development-from-source) guide and
[Environment Configuration](../development/environment.md).

## Backups and restore

Follow [Database Backup and Restore Verification](backup-restore.md)
for logical backup and isolated restore checks. Never use production or
institutional data in automated tests. The repository does not choose a
backup destination, encryption system, retention period, or recovery
objective; operators must configure off-host protected storage.
