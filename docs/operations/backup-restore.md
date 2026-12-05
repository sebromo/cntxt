# Database Backup and Restore Verification

This repository does not select a backup destination, encryption system,
retention period, or recovery objective. Operators must provide an
operator-controlled, off-host encrypted destination and protect dumps as
institutional data. Never put backups in the repository or a container image.

## Create a logical backup

For the self-contained Compose deployment, write the dump outside the
repository and restrict its permissions:

```bash
umask 077
mkdir -p "$HOME/secure-backups"
docker compose exec -T db sh -ec \
  'pg_dump -U "$POSTGRES_USER" -d "$CNTXT_DB_NAME" --format=custom' \
  > "$HOME/secure-backups/cntxt-$(date +%Y%m%d-%H%M%S).dump"
```

For external PostgreSQL, use the operator's approved `pg_dump` client and
credential mechanism against the CNTXT database. Keep credentials out of
command history and logs. Verify that the dump exists and has a nonzero size,
then transfer and encrypt it according to the operator's policy.

## Restore to a disposable database

Never use an active database as a restore-verification target. The following
example is for the local Compose database and creates a separate
`cntxt_restore_verify` database. Confirm the name is not the active
`CNTXT_DB_NAME` before running it:

```bash
docker compose exec -T db sh -ec \
  'test "$CNTXT_DB_NAME" != cntxt_restore_verify &&
   createdb -U "$POSTGRES_USER" -O "$CNTXT_MIGRATOR_USER" cntxt_restore_verify'
docker compose exec -T db sh -ec \
  'pg_restore -U "$POSTGRES_USER" -d cntxt_restore_verify --exit-on-error
   --single-transaction --no-owner --no-acl --role="$CNTXT_MIGRATOR_USER"' \
  < "$HOME/secure-backups/cntxt-backup.dump"
docker compose exec -T db psql -U "$POSTGRES_USER" -d cntxt_restore_verify \
  -v ON_ERROR_STOP=1 -f /opt/cntxt/prepare-existing.sql
```

The preparation script reapplies the runtime-role grants and revokes access to
the migration ledger. For an external database, an authorized DBA must create
a distinct disposable database and apply equivalent role/schema grants before
verification. Do not drop the disposable database until verification and any
required follow-up investigation are complete.

## Verify restored state

Run the read-only verifier from the database container for the local Compose
mode. It compares the explicitly named restore database with the active
database, checks migration versions and checksums, compares CNTXT relation
counts, and connects as the runtime role to verify DML access without schema
creation or migration-ledger access. The script does not read or print
institutional row contents:

```bash
docker compose exec -T -e CNTXT_RESTORE_DATABASE_NAME=cntxt_restore_verify db \
  sh -s < scripts/verify-restored-db.sh
```

For external PostgreSQL, set `CNTXT_SOURCE_DATABASE_URL`,
`CNTXT_RESTORE_DATABASE_URL`, and `CNTXT_RUNTIME_DATABASE_URL` to the source,
disposable restore, and runtime-role connections respectively. Also set
`CNTXT_RESTORE_DATABASE_NAME` to the exact restore database name and
`CNTXT_RUNTIME_ROLE` to the least-privileged runtime role, then run:

```bash
scripts/verify-restored-db.sh
```

Use URL-encoded credentials or a protected libpq credential file. The
verification script is read-only and refuses to continue when the connected
restore database has the same name as the source or differs from the
explicitly named target. Compare the database and application object counts
with the approved backup snapshot when source data may have changed since the
backup was taken.

The verifier has been exercised end to end against a disposable PostgreSQL 17
database containing the CNTXT schema: a dump was restored into a separate
database, the runtime grants were reapplied, and migration checksums, relation
counts, and runtime-role permissions matched. No operator-provided or
institutional backup was restored, so this does not validate recovery for any
deployed CNTXT installation.
