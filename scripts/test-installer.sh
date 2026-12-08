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
    [[ "${FAKE_EXTERNAL_UNREACHABLE:-}" == yes ]] && return 42
    printf '%s|%s\n' "${FAKE_EXTERNAL_VERSION:-19}" "${FAKE_EXTERNAL_INITIALIZED:-f}"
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
  unset CNTXT_ENV_FILE CNTXT_COMPOSE_FILE CNTXT_DATABASE_URL DATABASE_URL
  unset COMPOSE_PROJECT_NAME CNTXT_PREVIEW_ID
  unset FAKE_DOCKER_VOLUME FAKE_DOCKER_CONTAINER FAKE_DOCKER_CONTAINER_WORKING_DIR
  unset FAKE_PREVIEW_PROJECT FAKE_PREVIEW_VOLUME FAKE_PREVIEW_CONTAINER
  unset FAKE_FAIL_MIGRATE FAKE_FAIL_BOOTSTRAP FAKE_DATABASE_STATE
  unset FAKE_EXTERNAL_VERSION FAKE_EXTERNAL_UNREACHABLE
}

run_interactive_wizard() {
  local name="$1" database_choice="$2" database_url="${3:-}" root
  setup_root "$name"
  root="$ROOT_DIR"
  : >"$ROOT_DIR/docker-compose.external.yml"
  export TEST_ROOT_DIR="$root" TEST_COMPOSE_FILE=docker-compose.yml
  export FAKE_DOCKER_LOG ROOT_DIR COMPOSE_FILE INSTALL_MARKER
  export CNTXT_PUBLIC_URL=https://cntxt.example.test
  export CNTXT_ADMIN_EMAIL=admin@institution.example
  export CNTXT_ADMIN_NAME="CNTXT Administrator"
  unset CNTXT_INSTALL_CONFIRM CNTXT_COMPOSE_FILE CNTXT_DATABASE_URL
  declare -f docker >"$root/fake-docker.sh"
  local answers
  answers=$'https://cntxt.example.test\nadmin@institution.example\nCNTXT Administrator\nnot-a-real-test-password\nnot-a-real-test-password\n'
  if [[ "$database_choice" == 2 ]]; then
    answers+=$'2\n'
    answers+="$database_url"$'\n'
  else
    answers+=$'1\n'
  fi
  answers+=$'yes\n'
  if while IFS= read -r answer; do
    printf '%s\n' "$answer"
    sleep 0.1
  done < <(printf '%s' "$answers") |
    script -qefc "bash -c 'source \"\$TEST_ROOT_DIR/fake-docker.sh\"; source \"$SCRIPT_DIR/install.sh\"; ROOT_DIR=\"\$TEST_ROOT_DIR\"; INSTALL_MARKER=\"\$ROOT_DIR/.cntxt-installation\"; COMPOSE_FILE=\"\$TEST_COMPOSE_FILE\"; require_install_prerequisites() { :; }; resume_interrupted_install() { write_installation_state complete; }; fresh_wizard'" /dev/null \
      >"$root/interactive-output.log" 2>&1; then
    :
  else
    sed -n '1,100p' "$root/interactive-output.log" >&2
    printf 'Interactive installation selection failed.\n' >&2
    exit 1
  fi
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
export CNTXT_DATABASE_URL=postgresql://test:secret@db.example.test:5432/cntxt
export FAKE_EXTERNAL_INITIALIZED=t
assert_equal "$(detect_installation_state)" interrupted
export FAKE_EXTERNAL_INITIALIZED=f
assert_equal "$(detect_installation_state)" fresh
export FAKE_EXTERNAL_VERSION=18
if ( detect_installation_state >/dev/null 2>&1 ); then
  printf 'Unsupported external PostgreSQL versions must be rejected.\n' >&2
  exit 1
fi
export FAKE_EXTERNAL_VERSION=19
export FAKE_EXTERNAL_UNREACHABLE=yes
if ( validate_external_database >/dev/null 2>&1 ); then
  printf 'Unreachable external PostgreSQL servers must be rejected.\n' >&2
  exit 1
fi
unset FAKE_EXTERNAL_UNREACHABLE
if ( CNTXT_DATABASE_URL='not-a-postgres-url' validate_external_database >/dev/null 2>&1 ); then
  printf 'Invalid external PostgreSQL URLs must be rejected.\n' >&2
  exit 1
fi
export FAKE_EXTERNAL_INITIALIZED=t
if ( validate_external_database >/dev/null 2>&1 ); then
  printf 'External databases containing objects must be rejected.\n' >&2
  exit 1
fi
assert_equal "$(mask_database_connection "$CNTXT_DATABASE_URL")" "postgresql://***:***@<server>/<database>"
unset CNTXT_DATABASE_URL FAKE_EXTERNAL_INITIALIZED

if ! command -v script >/dev/null 2>&1; then
  printf 'The installer wizard tests require the util-linux script command.\n' >&2
  exit 1
fi
run_interactive_wizard interactive-internal 1
grep -q '^CNTXT_COMPOSE_FILE=docker-compose.yml$' "$ROOT_DIR/.env"
grep -q 'Database: PostgreSQL managed by CNTXT (recommended)' "$ROOT_DIR/interactive-output.log"
run_interactive_wizard interactive-external 2 postgresql://wizard-user:secret-value@db.example.test:5432/cntxt
external_wizard_root="$ROOT_DIR"
grep -q '^CNTXT_COMPOSE_FILE=docker-compose.external.yml$' "$ROOT_DIR/.env"
grep -q "^DATABASE_URL='postgresql://wizard-user:secret-value@db.example.test:5432/cntxt'$" "$ROOT_DIR/.env"
grep -q 'postgresql://\*\*\*:\*\*\*@<server>/<database>' "$ROOT_DIR/interactive-output.log"
if grep -Fq 'secret-value' "$ROOT_DIR/interactive-output.log"; then
  printf 'The external database credential was displayed by the wizard.\n' >&2
  exit 1
fi

setup_root cancelled-wizard
export TEST_ROOT_DIR="$ROOT_DIR" TEST_COMPOSE_FILE=docker-compose.yml
answers=$'https://cntxt.example.test\nadmin@institution.example\nCNTXT Administrator\nnot-a-real-test-password\nnot-a-real-test-password\n1\nno\n'
if while IFS= read -r answer; do
  printf '%s\n' "$answer"
  sleep 0.1
done < <(printf '%s' "$answers") |
  script -qefc "bash -c 'source \"$SCRIPT_DIR/install.sh\"; ROOT_DIR=\"\$TEST_ROOT_DIR\"; INSTALL_MARKER=\"\$ROOT_DIR/.cntxt-installation\"; COMPOSE_FILE=\"\$TEST_COMPOSE_FILE\"; require_install_prerequisites() { :; }; resume_interrupted_install() { write_installation_state complete; }; fresh_wizard'" \
    /dev/null >"$ROOT_DIR/cancelled-output.log" 2>&1; then
  printf 'Cancelling the installation review must stop before creating configuration.\n' >&2
  exit 1
fi
[[ ! -e "$ROOT_DIR/.env" && ! -e "$INSTALL_MARKER" ]] ||
  { printf 'Cancelling the installation wrote configuration or state.\n' >&2; exit 1; }
ROOT_DIR="$external_wizard_root"
INSTALL_MARKER="$ROOT_DIR/.cntxt-installation"

setup_root interactive-defaults
default_wizard_root="$ROOT_DIR"
export TEST_ROOT_DIR="$ROOT_DIR" TEST_COMPOSE_FILE=docker-compose.yml
unset CNTXT_PUBLIC_URL CNTXT_ADMIN_EMAIL CNTXT_ADMIN_NAME CNTXT_ADMIN_PASSWORD
answers=$'\n\nadmin@institution.example\n\n\n'
answers+=$'not-a-real-test-password\nnot-a-real-test-password\n\nyes\n'
if while IFS= read -r answer; do
  printf '%s\n' "$answer"
  sleep 0.1
done < <(printf '%s' "$answers") |
  script -qefc "bash -c 'source \"$SCRIPT_DIR/install.sh\"; ROOT_DIR=\"\$TEST_ROOT_DIR\"; INSTALL_MARKER=\"\$ROOT_DIR/.cntxt-installation\"; COMPOSE_FILE=\"\$TEST_COMPOSE_FILE\"; require_install_prerequisites() { :; }; resume_interrupted_install() { write_installation_state complete; }; fresh_wizard'" \
    /dev/null >"$ROOT_DIR/defaults-output.log" 2>&1; then
  :
else
  sed -n '1,100p' "$ROOT_DIR/defaults-output.log" >&2
  printf 'The wizard did not accept its documented defaults.\n' >&2
  exit 1
fi
grep -q 'Public URL: http://localhost:8080' "$ROOT_DIR/defaults-output.log"
grep -q 'Administrator: CNTXT Administrator (admin@institution.example)' "$ROOT_DIR/defaults-output.log"
grep -q 'Enter a valid institutional email address.' "$ROOT_DIR/defaults-output.log"
grep -q 'Use a password between 12 and 128 characters.' "$ROOT_DIR/defaults-output.log"
grep -q '^PUBLIC_URL=http://localhost:8080$' "$ROOT_DIR/.env"
grep -q '^CNTXT_COMPOSE_FILE=docker-compose.yml$' "$ROOT_DIR/.env"
ROOT_DIR="$external_wizard_root"
INSTALL_MARKER="$ROOT_DIR/.cntxt-installation"

(
  export TEST_ROOT_DIR="$external_wizard_root" TEST_COMPOSE_FILE=docker-compose.yml
  export FAKE_DOCKER_LOG="$external_wizard_root/docker.log"
  export -f docker
  source "$SCRIPT_DIR/install.sh"
  ROOT_DIR="$TEST_ROOT_DIR"
  INSTALL_MARKER="$ROOT_DIR/.cntxt-installation"
  COMPOSE_FILE="$TEST_COMPOSE_FILE"
  unset CNTXT_COMPOSE_FILE CNTXT_DATABASE_URL
  resolve_compose_configuration
  assert_equal "$COMPOSE_FILE" docker-compose.external.yml
  assert_equal "$CNTXT_DATABASE_URL" "postgresql://wizard-user:secret-value@db.example.test:5432/cntxt"
  compose status
  wait_for_application() { :; }
  restart_application
)
grep -q -- '--file.*/docker-compose.external.yml status' "$ROOT_DIR/docker.log"
grep -q -- '--file.*/docker-compose.external.yml restart api web' "$ROOT_DIR/docker.log"
(
  ROOT_DIR="$external_wizard_root"
  INSTALL_MARKER="$ROOT_DIR/.cntxt-installation"
  COMPOSE_FILE=docker-compose.yml
  DATABASE_URL=postgresql://different:credential@other.example.test:5432/other
  unset CNTXT_COMPOSE_FILE CNTXT_DATABASE_URL
  resolve_compose_configuration
  if [[ "$DATABASE_URL" != "postgresql://wizard-user:secret-value@db.example.test:5432/cntxt" ]]; then
    printf 'The saved database URL did not override the ambient DATABASE_URL.\n' >&2
    exit 1
  fi
)
if (
  ROOT_DIR="$external_wizard_root"
  INSTALL_MARKER="$ROOT_DIR/.cntxt-installation"
  COMPOSE_FILE=docker-compose.yml
  CNTXT_DATABASE_URL=postgresql://different:credential@other.example.test:5432/other
  unset CNTXT_COMPOSE_FILE DATABASE_URL
  resolve_compose_configuration
) >/dev/null 2>&1; then
  printf 'A conflicting external database selector must be rejected.\n' >&2
  exit 1
fi
if grep -Fq 'secret-value' "$ROOT_DIR/docker.log"; then
  printf 'The external database credential appeared in Docker command output.\n' >&2
  exit 1
fi

setup_root legacy-internal
printf 'POSTGRES_PASSWORD=legacy-secret\nDATABASE_URL=postgresql://cntxt:legacy-secret@db:5432/cntxt\n' >"$ROOT_DIR/.env"
printf 'complete\n' >"$INSTALL_MARKER"
resolve_compose_configuration
assert_equal "$COMPOSE_FILE" docker-compose.yml
assert_equal "$(detect_installation_state)" complete
setup_root legacy-external
printf "DATABASE_URL='postgresql://legacy:secret@db.example.test:5432/cntxt'\n" >"$ROOT_DIR/.env"
printf 'complete\n' >"$INSTALL_MARKER"
resolve_compose_configuration
assert_equal "$COMPOSE_FILE" docker-compose.external.yml
assert_equal "$(detect_installation_state)" complete
if ( CNTXT_COMPOSE_FILE=docker-compose.yml resolve_compose_configuration >/dev/null 2>&1 ); then
  printf 'An explicit compose mode must not silently switch a saved external installation.\n' >&2
  exit 1
fi

setup_root incomplete-configuration
printf 'PUBLIC_URL=https://cntxt.example.test\n' >"$ROOT_DIR/.env"
if ( resolve_compose_configuration >/dev/null 2>&1 ); then
  printf 'An unidentifiable saved installation must not default to internal PostgreSQL.\n' >&2
  exit 1
fi
if ( CNTXT_COMPOSE_FILE=docker-compose.external.yml resolve_compose_configuration >/dev/null 2>&1 ); then
  printf 'An explicit Compose override must not make an incomplete saved configuration valid.\n' >&2
  exit 1
fi
if ( CNTXT_ENV_FILE=missing.env resolve_compose_configuration >/dev/null 2>&1 ); then
  printf 'A missing explicitly selected environment file must be rejected.\n' >&2
  exit 1
fi

setup_root missing-internal-database-url
printf 'CNTXT_COMPOSE_FILE=docker-compose.yml\nPOSTGRES_PASSWORD=saved-secret\n' >"$ROOT_DIR/.env"
if ( DATABASE_URL=postgresql://ambient:ambient@other.example.test/cntxt resolve_compose_configuration >/dev/null 2>&1 ); then
  printf 'An ambient database URL must not complete an incomplete saved internal configuration.\n' >&2
  exit 1
fi
setup_root duplicate-compose-mode
printf 'CNTXT_COMPOSE_FILE=docker-compose.yml\nCNTXT_COMPOSE_FILE=docker-compose.external.yml\nPOSTGRES_PASSWORD=saved-secret\nDATABASE_URL=postgresql://cntxt:saved@db:5432/cntxt\n' \
  >"$ROOT_DIR/.env"
if ( resolve_compose_configuration >/dev/null 2>&1 ); then
  printf 'Duplicate saved Compose settings must be rejected.\n' >&2
  exit 1
fi
setup_root missing-external-database-url
printf 'CNTXT_COMPOSE_FILE=docker-compose.external.yml\n' >"$ROOT_DIR/.env"
if ( resolve_compose_configuration >/dev/null 2>&1 ); then
  printf 'A saved external installation without its database URL must be rejected.\n' >&2
  exit 1
fi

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

setup_root management-menu-recovery
if printf '1\n10\n' |
  script -qefc "bash -c 'source \"$SCRIPT_DIR/install.sh\"; update_installation() { printf \"simulated update failure\\n\" >&2; return 42; }; management_menu'" \
    /dev/null >"$ROOT_DIR/management-menu.log" 2>&1; then
  :
else
  sed -n '1,100p' "$ROOT_DIR/management-menu.log" >&2
  printf 'The management menu exited after a recoverable failed action.\n' >&2
  exit 1
fi
[[ "$(grep -c '10. Exit' "$ROOT_DIR/management-menu.log")" -ge 2 ]] ||
  { printf 'The management menu did not return after a failed action.\n' >&2; exit 1; }
grep -q 'simulated update failure' "$ROOT_DIR/management-menu.log"
grep -q 'returning to the management menu' "$ROOT_DIR/management-menu.log"

printf 'Installer detection, validation, secret-file permissions, no-overwrite, and retry-safety tests passed.\n'
