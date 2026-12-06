# CNTXT Deployment

CNTXT is a single-instance, self-hosted application. The default Docker
deployment uses one PostgreSQL database (`cntxt`), one database account
(`cntxt`), and one connection URL (`DATABASE_URL`) shared by the API and its
one-shot migration service.

## Standard Docker installation

Requirements: Docker Engine and Docker Compose v2.

```bash
cp .env.example .env
# Edit the required settings.
docker compose up --build -d
```

Set these values in `.env`:

| Variable                 | Meaning                                                                                                      |
| ------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `POSTGRES_DB`            | Database initialized by the official PostgreSQL image. Use `cntxt`.                                          |
| `POSTGRES_USER`          | Initial database owner and the sole CNTXT account. Use `cntxt`.                                              |
| `POSTGRES_PASSWORD`      | Password for that account. Choose a strong random value.                                                     |
| `DATABASE_URL`           | PostgreSQL URL used by both migrations and the API. Inside Compose, the host is `db` and the port is `5432`. |
| `BETTER_AUTH_SECRET`     | Stable, randomly generated secret used by Better Auth and as HKDF input for OAuth-secret encryption.         |
| `COMPOSE_PUBLIC_ORIGIN`  | Browser-visible origin, such as `http://localhost:8080` or the public HTTPS origin behind Cloudflare Tunnel. |
| `GOOGLE_ALLOWED_DOMAINS` | Exact institution email domain(s), used to seed first-install authentication settings.                       |

Use the same database name, user, and password in `DATABASE_URL`. URL-encode
reserved characters in its username or password. The example uses a
URL-safe password placeholder; replace it in both settings. The application
authentication secret and database password are separate secrets.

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

The `cntxt-postgres` named volume preserves PostgreSQL data. The separate
`cntxt-branding` named volume preserves uploaded site branding. `docker
compose down` preserves both volumes. Never use `docker compose down -v`
unless you intentionally want to delete both sets of data.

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
PostgreSQL or expose the VM's application ports directly. Set
`COMPOSE_PUBLIC_ORIGIN` to the exact browser-facing origin.

## First administrator and Google sign-in

Creating the database does not create an administrator or load institutional
records. To create the initial password administrator, temporarily set
`AUTH_BOOTSTRAP_PASSWORD` in `.env` and run:

```bash
docker compose --profile admin-bootstrap run --rm admin-bootstrap \
  admin@example.edu "CNTXT Administrator"
```

The email domain must match `GOOGLE_ALLOWED_DOMAINS`. Remove the temporary
password from `.env` after the one-time bootstrap. The administrator can then
configure Google OAuth in **Administration → Autenticación**. OAuth secrets
are encrypted with AES-256-GCM using an HKDF-SHA-256 key derived from
`BETTER_AUTH_SECRET` with a CNTXT-specific context. Keep that secret stable
and backed up; losing it prevents session validation and decryption of saved
OAuth credentials.

For an existing installation with credentials encrypted by the previous
standalone key, temporarily set `LEGACY_AUTH_SETTINGS_ENCRYPTION_KEY` to the
old 32-byte hexadecimal key. After startup, save the OAuth settings to
re-encrypt the stored credential with the derived key, then remove the legacy
setting. Fresh installations do not need a separate encryption key.

## Externally managed PostgreSQL

Use `docker-compose.external.yml` when PostgreSQL is managed separately. Set
the same `DATABASE_URL` for the migration and API services. From inside the
container, `localhost` refers to the container; use a hostname reachable from
the Compose network (on Linux, `host.docker.internal` is mapped to the host
gateway). The configured database account must own the CNTXT database/schema
or have equivalent schema-creation and DDL privileges. Protect the database
with a private network and firewall; never expose its port publicly.

```bash
docker compose --file docker-compose.external.yml up --build -d
docker compose --file docker-compose.external.yml ps --all
docker compose --file docker-compose.external.yml logs --tail=100 migrate api
```

The external mode does not initialize PostgreSQL or alter another service's
database. Ensure `DATABASE_URL` targets a database dedicated to CNTXT.

## Source development

Install Node.js 26 and npm, set `DATABASE_URL` to a reachable PostgreSQL
database (use `localhost` when Node runs on the host), and provide
`BETTER_AUTH_SECRET` and local auth origins. Then run:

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
