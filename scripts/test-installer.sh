#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
source "$SCRIPT_DIR/install.sh"

TMP_DIR="$(mktemp -d)"
trap 'rm -rf -- "$TMP_DIR"' EXIT

docker() {
  printf '%s\n' "$*" >>"$FAKE_DOCKER_LOG"
  local requested_project="" requested_volume="" requested_working_dir=""
  local argument
  for argument in "$@"; do
    if [[ "$argument" == label=com.docker.compose.project.working_dir=* ]]; then
      requested_working_dir="${argument#label=com.docker.compose.project.working_dir=}"
    elif [[ "$argument" == label=com.docker.compose.project=* ]]; then
      requested_project="${argument#label=com.docker.compose.project=}"
    elif [[ "$argument" == label=com.docker.compose.volume=* ]]; then
      requested_volume="${argument#label=com.docker.compose.volume=}"
    fi
  done
  if [[ "$1" == info || "$2" == version ]]; then return 0; fi
  if [[ "$1" == volume && "$requested_volume" == "${FAKE_DOCKER_VOLUME:-}" && -n "${FAKE_DOCKER_VOLUME:-}" ]]; then
    printf '%s\n' "$FAKE_DOCKER_VOLUME"
    return 0
  fi
  if [[ "$1" == ps && -n "${FAKE_DOCKER_CONTAINER:-}" &&
    "$requested_project" == "$(compose_project_name)" &&
    "$requested_working_dir" == "${FAKE_DOCKER_CONTAINER_WORKING_DIR:-}" ]]; then
    printf '%s\n' "$FAKE_DOCKER_CONTAINER"
    return 0
  fi
  if [[ "$1" == volume && -n "${FAKE_PREVIEW_VOLUME:-}" && "$requested_project" == "$FAKE_PREVIEW_PROJECT" ]]; then
    printf '%s\n' "$FAKE_PREVIEW_VOLUME"
    return 0
  fi
  if [[ "$1" == ps && -n "${FAKE_PREVIEW_CONTAINER:-}" && "$requested_project" == "$FAKE_PREVIEW_PROJECT" ]]; then
    printf '%s\n' "$FAKE_PREVIEW_CONTAINER"
    return 0
  fi
  if [[ "$1" == compose && "$*" == *"database-inspection"* ]]; then
    printf '%s\n' "${FAKE_EXTERNAL_INITIALIZED:-f}"
    return 0
  fi
  if [[ "$1" == compose && "$*" == *"run --rm --no-deps --entrypoint node migrate"* ]]; then
    printf '%s\n' "${FAKE_DATABASE_STATE:-0,0,0,0,0}"
    return 0
  fi
  if [[ "$1" == compose && "$*" == *"run --rm migrate"* ]]; then
    [[ "${FAKE_FAIL_MIGRATE:-}" == yes ]] && return 42
    FAKE_DATABASE_STATE=1,1,1,0,1
    return 0
  fi
  if [[ "$1" == compose && "$*" == *"admin-bootstrap"* ]]; then
    [[ "${FAKE_FAIL_BOOTSTRAP:-}" == yes ]] && return 42
    FAKE_DATABASE_STATE=1,1,1,1,1
    return 0
  fi
  return 0
}

assert_equal() {
  [[ "$1" == "$2" ]] || {
    printf 'Expected <%s>, got <%s>\n' "$2" "$1" >&2
    exit 1
  }
}

setup_root() {
  ROOT_DIR="$TMP_DIR/$1"
  mkdir -p "$ROOT_DIR"
  COMPOSE_FILE=docker-compose.yml
  INSTALL_MARKER="$ROOT_DIR/.cntxt-installation"
  : >"$ROOT_DIR/docker-compose.yml"
  FAKE_DOCKER_LOG="$ROOT_DIR/docker.log"
  : >"$FAKE_DOCKER_LOG"
  unset COMPOSE_PROJECT_NAME CNTXT_PREVIEW_ID
  unset FAKE_DOCKER_VOLUME FAKE_DOCKER_CONTAINER FAKE_DOCKER_CONTAINER_WORKING_DIR
  unset FAKE_PREVIEW_PROJECT FAKE_PREVIEW_VOLUME FAKE_PREVIEW_CONTAINER
  unset FAKE_FAIL_MIGRATE FAKE_FAIL_BOOTSTRAP FAKE_DATABASE_STATE
}

setup_root state
assert_equal "$(detect_installation_state)" fresh
touch "$ROOT_DIR/.env"
assert_equal "$(detect_installation_state)" interrupted
rm "$ROOT_DIR/.env"
printf 'complete\n' >"$INSTALL_MARKER"
assert_equal "$(detect_installation_state)" complete
printf 'invalid\n' >"$INSTALL_MARKER"
assert_equal "$(detect_installation_state)" interrupted
rm "$INSTALL_MARKER"
FAKE_DOCKER_VOLUME=cntxt-postgres
assert_equal "$(detect_installation_state)" interrupted
FAKE_DOCKER_VOLUME=cntxt-branding
assert_equal "$(detect_installation_state)" interrupted
FAKE_DOCKER_VOLUME=cntxt-auth-secret
assert_equal "$(detect_installation_state)" interrupted
unset FAKE_DOCKER_VOLUME
FAKE_DOCKER_CONTAINER=container-id
assert_equal "$(detect_installation_state)" fresh
FAKE_DOCKER_CONTAINER_WORKING_DIR=/unrelated/cntxt
assert_equal "$(detect_installation_state)" fresh
FAKE_DOCKER_CONTAINER_WORKING_DIR="$ROOT_DIR"
assert_equal "$(detect_installation_state)" interrupted
unset FAKE_DOCKER_CONTAINER FAKE_DOCKER_CONTAINER_WORKING_DIR
grep -q 'label=com.docker.compose.project.working_dir=' "$FAKE_DOCKER_LOG"
touch "$ROOT_DIR/.env.local-preview"
assert_equal "$(detect_installation_state)" interrupted
rm "$ROOT_DIR/.env.local-preview"

setup_root cntxt
FAKE_PREVIEW_PROJECT=cntxt-preview-ed1000afb2a2
FAKE_PREVIEW_VOLUME=cntxt-preview-ed1000afb2a2_cntxt-postgres
FAKE_PREVIEW_CONTAINER=cntxt-preview-ed1000afb2a2-db-1
assert_equal "$(detect_installation_state)" fresh
grep -q 'label=com.docker.compose.project=cntxt' "$FAKE_DOCKER_LOG"

export CNTXT_PREVIEW_ID=ed1000afb2a2
assert_equal "$(compose_project_name)" cntxt-preview-ed1000afb2a2
assert_equal "$(detect_installation_state)" interrupted
compose ps --all
grep -q -- '--project-name cntxt-preview-ed1000afb2a2' "$FAKE_DOCKER_LOG"
unset CNTXT_PREVIEW_ID FAKE_PREVIEW_PROJECT FAKE_PREVIEW_VOLUME FAKE_PREVIEW_CONTAINER
if ( CNTXT_PREVIEW_ID='bad/id' compose_project_name >/dev/null 2>&1 ); then
  printf 'Invalid preview identifiers must be rejected.\n' >&2
  exit 1
fi

setup_root external
COMPOSE_FILE=docker-compose.external.yml
: >"$ROOT_DIR/docker-compose.external.yml"
export CNTXT_DATABASE_URL=postgres://test
export FAKE_EXTERNAL_INITIALIZED=t
assert_equal "$(detect_installation_state)" interrupted
export FAKE_EXTERNAL_INITIALIZED=f
assert_equal "$(detect_installation_state)" fresh
unset CNTXT_DATABASE_URL FAKE_EXTERNAL_INITIALIZED

validate_public_url "https://cntxt.example.test"
validate_public_url "http://localhost:8080/"
if validate_public_url "http://cntxt.example.test"; then exit 1; fi
if validate_public_url "https://cntxt.example.test/path"; then exit 1; fi
validate_email "admin@institution.example"
if validate_email "not-an-email"; then exit 1; fi

setup_root fresh
export CNTXT_INSTALL_CONFIRM=yes
export CNTXT_PUBLIC_URL=https://cntxt.example.test
export CNTXT_ADMIN_EMAIL=admin@institution.example
export CNTXT_ADMIN_NAME="CNTXT Administrator"
export CNTXT_ADMIN_PASSWORD=not-a-real-test-password
fresh_wizard
[[ -f "$ROOT_DIR/.env" && -f "$INSTALL_MARKER" ]]
assert_equal "$(cat "$INSTALL_MARKER")" complete
assert_equal "$(stat -c '%a' "$ROOT_DIR/.env")" 600
grep -q '^POSTGRES_PASSWORD=[a-f0-9]\{64\}$' "$ROOT_DIR/.env"
grep -q '^PUBLIC_URL=https://cntxt.example.test$' "$ROOT_DIR/.env"
if grep -q 'not-a-real-test-password' "$ROOT_DIR/.env"; then
  printf 'Administrator password must not be persisted in .env.\n' >&2
  exit 1
fi
before="$(sha256sum "$ROOT_DIR/.env")"
if (fresh_wizard >/dev/null 2>&1); then
  printf 'Fresh setup must refuse to overwrite .env.\n' >&2
  exit 1
fi
assert_equal "$(sha256sum "$ROOT_DIR/.env")" "$before"

setup_root interrupted
export FAKE_DATABASE_STATE=0,0,0,0,0
export FAKE_FAIL_MIGRATE=yes
if (fresh_wizard >/dev/null 2>&1); then
  printf 'The simulated migration failure should fail installation.\n' >&2
  exit 1
fi
[[ -f "$ROOT_DIR/.env" ]]
assert_equal "$(stat -c '%a' "$ROOT_DIR/.env")" 600
assert_equal "$(cat "$INSTALL_MARKER")" initializing
assert_equal "$(detect_installation_state)" interrupted
before="$(sha256sum "$ROOT_DIR/.env")"
unset FAKE_FAIL_MIGRATE
resume_interrupted_install
assert_equal "$(sha256sum "$ROOT_DIR/.env")" "$before"
assert_equal "$(cat "$INSTALL_MARKER")" complete

setup_root bootstrap-interrupted
export FAKE_DATABASE_STATE=0,0,0,0,0
export FAKE_FAIL_BOOTSTRAP=yes
if (fresh_wizard >/dev/null 2>&1); then
  printf 'The simulated bootstrap failure should fail installation.\n' >&2
  exit 1
fi
[[ -f "$ROOT_DIR/.env" ]]
assert_equal "$(cat "$INSTALL_MARKER")" initializing
unset FAKE_FAIL_BOOTSTRAP
resume_interrupted_install
assert_equal "$(cat "$INSTALL_MARKER")" complete
[[ "${FAKE_DATABASE_STATE##*,}" == 1 ]]

setup_root upgrade
printf 'original configuration\n' >"$ROOT_DIR/.env"
chmod 600 "$ROOT_DIR/.env"
printf 'complete\n' >"$INSTALL_MARKER"
export FAKE_DATABASE_STATE=1,1,1,1,1
before="$(sha256sum "$ROOT_DIR/.env")"
update_installation
assert_equal "$(sha256sum "$ROOT_DIR/.env")" "$before"
if grep -q 'admin-bootstrap' "$FAKE_DOCKER_LOG"; then
  printf 'An upgrade must not rerun administrator bootstrap.\n' >&2
  exit 1
fi

printf 'Installer detection, validation, secret-file permissions, no-overwrite, and retry-safety tests passed.\n'
