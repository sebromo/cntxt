#!/bin/sh
set -eu

: "${CNTXT_RESTORE_DATABASE_NAME:?Set the disposable restore database name}"

runtime_role="${CNTXT_RUNTIME_ROLE:-${CNTXT_APP_USER:?Set CNTXT_APP_USER}}"
restore_database="${CNTXT_RESTORE_EXPECTED_DATABASE:-$CNTXT_RESTORE_DATABASE_NAME}"
source_url="${CNTXT_SOURCE_DATABASE_URL:-postgresql://${CNTXT_MIGRATOR_USER:?Set CNTXT_MIGRATOR_USER}:${CNTXT_MIGRATOR_PASSWORD:?Set CNTXT_MIGRATOR_PASSWORD}@127.0.0.1:5432/${CNTXT_DB_NAME:?Set CNTXT_DB_NAME}}"
restore_url="${CNTXT_RESTORE_DATABASE_URL:-postgresql://${CNTXT_MIGRATOR_USER}:${CNTXT_MIGRATOR_PASSWORD}@127.0.0.1:5432/${CNTXT_RESTORE_DATABASE_NAME}}"
runtime_url="${CNTXT_RUNTIME_DATABASE_URL:-postgresql://${CNTXT_APP_USER}:${CNTXT_APP_PASSWORD:?Set CNTXT_APP_PASSWORD}@127.0.0.1:5432/${CNTXT_RESTORE_DATABASE_NAME}}"

query() {
  psql "$1" -X -qAt -v ON_ERROR_STOP=1 -c "$2"
}

source_database="$(query "$source_url" "SELECT current_database()")"
restored_database="$(query "$restore_url" "SELECT current_database()")"

if [ "$restored_database" = "$source_database" ]; then
  echo "Refusing verification: source and restore database names must differ." >&2
  exit 1
fi
if [ "$restored_database" != "$restore_database" ]; then
  echo "Refusing verification: connected database does not match the explicitly named restore target." >&2
  exit 1
fi

ledger_query="SELECT count(*)::text || ':' || COALESCE(max(version), 0)::text || ':' ||
  md5(COALESCE(string_agg(version::text || ':' || name || ':' || checksum, E'\n' ORDER BY version), ''))
  FROM cntxt.schema_migrations"
source_ledger="$(query "$source_url" "$ledger_query")"
restored_ledger="$(query "$restore_url" "$ledger_query")"
if [ "$source_ledger" != "$restored_ledger" ]; then
  echo "Restore verification failed: migration versions or checksums differ." >&2
  exit 1
fi

object_query="SELECT count(*) FROM pg_class relation
  JOIN pg_namespace schema ON schema.oid = relation.relnamespace
  WHERE schema.nspname = 'cntxt' AND relation.relkind IN ('r', 'p', 'v', 'm', 'S')"
source_objects="$(query "$source_url" "$object_query")"
restored_objects="$(query "$restore_url" "$object_query")"
if [ "$source_objects" != "$restored_objects" ]; then
  echo "Restore verification failed: CNTXT relation counts differ." >&2
  exit 1
fi

permissions_query="SELECT
  (current_user = :'runtime_role')::text,
  (current_database() = :'restore_database')::text,
  has_database_privilege(current_user, current_database(), 'CONNECT')::text,
  (NOT has_database_privilege(current_user, current_database(), 'CREATE'))::text,
  has_schema_privilege(current_user, 'cntxt', 'USAGE')::text,
  (NOT has_schema_privilege(current_user, 'cntxt', 'CREATE'))::text,
  (NOT has_table_privilege(current_user, 'cntxt.schema_migrations', 'SELECT'))::text,
  COALESCE((
    SELECT bool_and(
      has_table_privilege(current_user, format('%I.%I', schemaname, tablename), 'SELECT')
      AND has_table_privilege(current_user, format('%I.%I', schemaname, tablename), 'INSERT')
      AND has_table_privilege(current_user, format('%I.%I', schemaname, tablename), 'UPDATE')
      AND has_table_privilege(current_user, format('%I.%I', schemaname, tablename), 'DELETE')
    )
    FROM pg_tables WHERE schemaname = 'cntxt' AND tablename <> 'schema_migrations'
  ), false)::text,
  COALESCE((
    SELECT bool_and(
      has_sequence_privilege(current_user, format('%I.%I', sequence_schema, sequence_name), 'USAGE')
      AND has_sequence_privilege(current_user, format('%I.%I', sequence_schema, sequence_name), 'SELECT')
    )
    FROM information_schema.sequences WHERE sequence_schema = 'cntxt'
  ), true)::text"
permissions="$(printf '%s\n' "$permissions_query" | psql "$runtime_url" -X -qAt -F '|' -v ON_ERROR_STOP=1 \
  --set=runtime_role="$runtime_role" \
  --set=restore_database="$restore_database")"
if [ "$permissions" != "true|true|true|true|true|true|true|true|true" ]; then
  echo "Restore verification failed: runtime-role checks (role, database, connect, no database DDL, schema usage, no schema DDL, no ledger read, table DML, sequence access): $permissions" >&2
  exit 1
fi

printf 'Restore verification passed for disposable database %s: %s CNTXT relations; migration ledger matched.\n' \
  "$restored_database" "$restored_objects"
