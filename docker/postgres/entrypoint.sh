#!/bin/sh
set -eu

data_root="${CNTXT_POSTGRES_DATA_ROOT:-/var/lib/postgresql}"
pgdata="${PGDATA:-/var/lib/postgresql/19/docker}"

if [ -d "$data_root" ]; then
  legacy_version_file="$(find "$data_root" -type f -name PG_VERSION ! -path "$pgdata/PG_VERSION" -print -quit)"
  if [ -n "$legacy_version_file" ]; then
    legacy_version="$(cat "$legacy_version_file")"
    printf '%s\n' \
      "CNTXT refuses to initialize PostgreSQL ${PG_MAJOR:-19} because an existing PostgreSQL ${legacy_version} data directory was found at ${legacy_version_file}." \
      "Preserve the existing volume and follow docs/operations/deployment.md to back up and restore or perform a separately planned major-version migration. CNTXT never migrates or overwrites PostgreSQL data automatically." >&2
    exit 1
  fi
fi

exec docker-entrypoint.sh "$@"
