#!/usr/bin/env bash
set -euo pipefail

repository_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
test_root="$(mktemp -d)"
trap 'rm -rf -- "$test_root"' EXIT

mkdir -p "$test_root/bin" "$test_root/data/19/legacy/docker"
printf '19\n' > "$test_root/data/19/legacy/docker/PG_VERSION"
printf '#!/bin/sh\nexit 0\n' > "$test_root/bin/docker-entrypoint.sh"
chmod +x "$test_root/bin/docker-entrypoint.sh"

output=""
if output="$(PATH="$test_root/bin:$PATH" \
  CNTXT_POSTGRES_DATA_ROOT="$test_root/data" \
  PGDATA="$test_root/data/19/docker" \
  PG_MAJOR=19 \
  sh "$repository_root/docker/postgres/entrypoint.sh" postgres 2>&1)"; then
  printf 'The entrypoint accepted an existing PostgreSQL 19 data directory outside PGDATA.\n' >&2
  exit 1
fi
if [[ "$output" != *"existing PostgreSQL 19 data directory"* ]]; then
  printf 'The entrypoint failed without the expected diagnostic.\n%s\n' "$output" >&2
  exit 1
fi

mkdir -p "$test_root/data/19/docker"
printf '19\n' > "$test_root/data/19/docker/PG_VERSION"
rm "$test_root/data/19/legacy/docker/PG_VERSION"
PATH="$test_root/bin:$PATH" \
  CNTXT_POSTGRES_DATA_ROOT="$test_root/data" \
  PGDATA="$test_root/data/19/docker" \
  PG_MAJOR=19 \
  sh "$repository_root/docker/postgres/entrypoint.sh" postgres
