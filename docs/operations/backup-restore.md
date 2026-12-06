# Database Backup and Restore Verification

This repository does not select a backup destination, encryption system,
retention period, or recovery objective. Operators must provide an
operator-controlled, off-host encrypted destination and protect dumps as
institutional data. Never put backups in the repository or a container image.
The PostgreSQL dump does not contain the Better Auth signing/encryption
secret. Back up the Compose `cntxt-auth-secret` volume separately and restore
it together with the database; losing or mismatching it invalidates sessions
and prevents decrypting saved Google OAuth credentials. Protect this volume
backup with the same controls as the database dump.

## Create a logical backup

PostgreSQL 19 is the supported database version. Use PostgreSQL 19-compatible
`pg_dump` and `pg_restore` clients for backups and restores. For the
self-contained Compose deployment, write the dump outside the repository and
restrict its permissions; the commands below use the PostgreSQL 19 container's
client tools:

```bash
umask 077
mkdir -p "$HOME/secure-backups"
docker compose exec -T db sh -ec \
  'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' \
  > "$HOME/secure-backups/cntxt-$(date +%Y%m%d-%H%M%S).dump"
```

For external PostgreSQL 19, use the approved PostgreSQL 19-compatible
`pg_dump` client and credential mechanism against the dedicated CNTXT
database. Keep credentials out of command history and logs. Verify that the
dump exists and has a nonzero size, then transfer and encrypt it according to
the operator's policy.

## Restore to a disposable database

Never use an active database as a restore-verification target. Use PostgreSQL
19-compatible `pg_restore`; the following example creates a separate
`cntxt_restore_verify` database in the local Compose PostgreSQL 19 service:

```bash
docker compose exec -T db sh -ec \
  'test "$POSTGRES_DB" != cntxt_restore_verify &&
   createdb -U "$POSTGRES_USER" cntxt_restore_verify'
docker compose exec -T db pg_restore -U cntxt -d cntxt_restore_verify \
  --exit-on-error --single-transaction --no-owner --no-acl \
  < "$HOME/secure-backups/cntxt-backup.dump"
```

The `cntxt` account owns the disposable database and restored objects. Do not
drop the disposable database until verification and any required follow-up
investigation are complete.

For a major-version upgrade from PostgreSQL 17 or earlier, do not point the
PostgreSQL 19 container at the old data directory. Create a verified logical
backup with source-version-compatible tools, initialize a separate PostgreSQL
19 data volume, and restore the backup there with PostgreSQL 19-compatible
tools. The PostgreSQL image refuses to initialize when it finds an older
cluster elsewhere under its mounted data root; it does not run `pg_upgrade` or
modify the old volume.

## Verify restored state

The verifier compares the explicitly named restore database with the active
database, checks migration versions and checksums, compares CNTXT relation
counts, and confirms that the same database account owns and can access the
restored schema. It does not read or print institutional row contents.

Set the source and restore URLs to isolated databases, and the expected
restore database name. Use URL-encoded credentials:

```bash
export DATABASE_URL='postgresql://cntxt:password@host:5432/cntxt'
export CNTXT_RESTORE_DATABASE_URL='postgresql://cntxt:password@host:5432/cntxt_restore_verify'
export CNTXT_RESTORE_DATABASE_NAME=cntxt_restore_verify
scripts/verify-restored-db.sh
```

`CNTXT_SOURCE_DATABASE_URL` may be set instead of `DATABASE_URL` when the
source connection is different. The script refuses to continue when the
source and restore database names match, the restore target differs from the
explicit name, or the two connections use different database accounts.
Compare database and application object counts with the approved backup
snapshot when source data may have changed since the backup was taken.

Never run restore verification against Moodle, an institutional database, or
production data without an approved isolated restore target. Automated tests
must use synthetic data.
