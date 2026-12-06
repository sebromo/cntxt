#!/bin/sh
set -eu

: "${CNTXT_RESTORE_DATABASE_NAME:?Set the disposable restore database name}"
source_url="${CNTXT_SOURCE_DATABASE_URL:-${DATABASE_URL:?Set DATABASE_URL or CNTXT_SOURCE_DATABASE_URL}}"
: "${CNTXT_RESTORE_DATABASE_URL:?Set the disposable restore database URL}"

query() {
  psql "$1" -X -qAt -v ON_ERROR_STOP=1 -c "$2"
}

source_database="$(query "$source_url" "SELECT current_database()")"
restored_database="$(query "$CNTXT_RESTORE_DATABASE_URL" "SELECT current_database()")"
source_user="$(query "$source_url" "SELECT current_user")"
restored_user="$(query "$CNTXT_RESTORE_DATABASE_URL" "SELECT current_user")"

if [ "$restored_database" = "$source_database" ]; then
  echo "Refusing verification: source and restore database names must differ." >&2
  exit 1
fi
if [ "$restored_database" != "$CNTXT_RESTORE_DATABASE_NAME" ]; then
  echo "Refusing verification: connected database does not match the explicitly named restore target." >&2
  exit 1
fi
if [ "$source_user" != "$restored_user" ]; then
  echo "Restore verification failed: source and restored databases use different database accounts." >&2
  exit 1
fi

ledger_query="SELECT count(*)::text || ':' || COALESCE(max(version), 0)::text || ':' ||
  md5(COALESCE(string_agg(version::text || ':' || name || ':' || checksum, E'\n' ORDER BY version), ''))
  FROM cntxt.schema_migrations"
source_ledger="$(query "$source_url" "$ledger_query")"
restored_ledger="$(query "$CNTXT_RESTORE_DATABASE_URL" "$ledger_query")"
if [ "$source_ledger" != "$restored_ledger" ]; then
  echo "Restore verification failed: migration versions or checksums differ." >&2
  exit 1
fi

object_query="SELECT count(*) FROM pg_class relation
  JOIN pg_namespace schema ON schema.oid = relation.relnamespace
  WHERE schema.nspname = 'cntxt' AND relation.relkind IN ('r', 'p', 'v', 'm', 'S')"
source_objects="$(query "$source_url" "$object_query")"
restored_objects="$(query "$CNTXT_RESTORE_DATABASE_URL" "$object_query")"
if [ "$source_objects" != "$restored_objects" ]; then
  echo "Restore verification failed: CNTXT relation counts differ." >&2
  exit 1
fi

permissions_query="SELECT
  (current_user = :'expected_user')::text,
  (current_database() = :'expected_database')::text,
  (pg_get_userbyid((SELECT datdba FROM pg_database WHERE datname = current_database())) = current_user)::text,
  (pg_get_userbyid((SELECT nspowner FROM pg_namespace WHERE nspname = 'cntxt')) = current_user)::text,
  has_database_privilege(current_user, current_database(), 'CONNECT')::text,
  has_schema_privilege(current_user, 'cntxt', 'USAGE')::text,
  has_schema_privilege(current_user, 'cntxt', 'CREATE')::text,
  has_table_privilege(current_user, 'cntxt.schema_migrations', 'SELECT')::text"
permissions="$(printf '%s\n' "$permissions_query" | psql "$CNTXT_RESTORE_DATABASE_URL" -X -qAt -F '|' -v ON_ERROR_STOP=1 \
  --set=expected_user="$source_user" \
  --set=expected_database="$CNTXT_RESTORE_DATABASE_NAME")"
if [ "$permissions" != "true|true|true|true|true|true|true|true" ]; then
  echo "Restore verification failed: database account, ownership, schema access, or migration-ledger checks failed." >&2
  exit 1
fi

printf 'Restore verification passed for disposable database %s: %s CNTXT relations; migration ledger matched.\n' \
  "$restored_database" "$restored_objects"
