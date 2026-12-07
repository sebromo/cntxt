#!/usr/bin/env bash
set -euo pipefail

repository_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
test_root="$(mktemp -d)"
trap 'rm -rf -- "$test_root"' EXIT

pgdata="$test_root/data/19/docker"
mkdir -p "$test_root/bin" "$pgdata"
printf '19\n' > "$pgdata/PG_VERSION"
printf '#!/bin/sh\n: > "$ENTRYPOINT_CALLED"\n' > "$test_root/bin/docker-entrypoint.sh"
chmod +x "$test_root/bin/docker-entrypoint.sh"

assert_entrypoint_starts() {
  local output
  rm -f -- "$test_root/entrypoint-called"
  if ! output="$(PATH="$test_root/bin:$PATH" \
    ENTRYPOINT_CALLED="$test_root/entrypoint-called" \
    CNTXT_POSTGRES_DATA_ROOT="$test_root/data" \
    PGDATA="$pgdata" \
    PG_MAJOR=19 \
    sh "$repository_root/docker/postgres/entrypoint.sh" postgres 2>&1)"; then
    printf 'The entrypoint refused a valid cluster at PGDATA.\n%s\n' "$output" >&2
    exit 1
  fi
  if [[ ! -f "$test_root/entrypoint-called" ]]; then
    printf 'The entrypoint did not invoke the official PostgreSQL entrypoint.\n' >&2
    exit 1
  fi
}

assert_entrypoint_starts

mkdir -p "$pgdata/base/5"
printf '19\n' > "$pgdata/base/5/PG_VERSION"
assert_entrypoint_starts

mkdir -p "$test_root/data/19/legacy/docker"
printf '19\n' > "$test_root/data/19/legacy/docker/PG_VERSION"
rm -f -- "$test_root/entrypoint-called"
output=""
if output="$(PATH="$test_root/bin:$PATH" \
  ENTRYPOINT_CALLED="$test_root/entrypoint-called" \
  CNTXT_POSTGRES_DATA_ROOT="$test_root/data" \
  PGDATA="$pgdata" \
  PG_MAJOR=19 \
  sh "$repository_root/docker/postgres/entrypoint.sh" postgres 2>&1)"; then
  printf 'The entrypoint accepted an existing PostgreSQL 19 data directory outside PGDATA.\n' >&2
  exit 1
fi
if [[ "$output" != *"existing PostgreSQL 19 data directory"* ]]; then
  printf 'The entrypoint failed without the expected diagnostic.\n%s\n' "$output" >&2
  exit 1
fi
if [[ -f "$test_root/entrypoint-called" ]]; then
  printf 'The entrypoint invoked PostgreSQL despite finding a separate data directory.\n' >&2
  exit 1
fi
