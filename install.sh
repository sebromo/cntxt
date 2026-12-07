#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
COMPOSE_FILE="${CNTXT_COMPOSE_FILE:-docker-compose.yml}"
INSTALL_MARKER="$ROOT_DIR/.cntxt-installation"

fail() {
  printf 'Error: %s\n' "$*" >&2
  exit 1
}

wait_for_application() {
  wait_for_service_health api
  wait_for_service_health web
  printf 'API and web health checks passed.\n'
}

wait_for_service_health() {
  local service="$1" container status attempt
  container="$(compose ps --all --quiet "$service")" ||
    fail "Could not inspect the $service container health."
  [[ -n "$container" ]] || fail "No $service container exists; use ./install.sh update to recreate services safely."
  for ((attempt = 0; attempt < 60; attempt++)); do
    status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$container" 2>/dev/null || true)"
    if [[ "$status" == healthy ]]; then
      return
    fi
    sleep 2
  done
  fail "$service did not become healthy. Services and data are preserved; inspect status/logs and retry."
}

start_application() {
  if [[ "$COMPOSE_FILE" == "docker-compose.external.yml" ]]; then
    compose start api web
  else
    compose start db api web
  fi
  wait_for_application
}

restart_application() {
  if [[ "$COMPOSE_FILE" == "docker-compose.external.yml" ]]; then
    compose restart api web
  else
    compose restart db api web
  fi
  wait_for_application
}

compose() {
  local env_file
  local project_args=()
  if [[ -n "${CNTXT_PREVIEW_ID:-}" ]]; then
    project_args=(--project-name "$(compose_project_name)")
  fi
  env_file="$(saved_env_file 2>/dev/null || true)"
  if [[ -n "$env_file" ]]; then
    docker compose "${project_args[@]}" --project-directory "$ROOT_DIR" --env-file "$env_file" --file "$ROOT_DIR/$COMPOSE_FILE" "$@"
  else
    docker compose "${project_args[@]}" --project-directory "$ROOT_DIR" --file "$ROOT_DIR/$COMPOSE_FILE" "$@"
  fi
}

compose_project_name() {
  local project_name="${COMPOSE_PROJECT_NAME:-${ROOT_DIR##*/}}"
  if [[ -n "${CNTXT_PREVIEW_ID:-}" ]]; then
    local preview_id
    preview_id="$(printf '%s' "$CNTXT_PREVIEW_ID" | tr '[:upper:]' '[:lower:]')"
    [[ "$preview_id" =~ ^[a-z0-9][a-z0-9_-]{0,47}$ ]] ||
      fail "CNTXT_PREVIEW_ID must contain 1-48 letters, digits, hyphens, or underscores and start with a letter or digit."
    project_name="cntxt-preview-$preview_id"
  fi
  printf '%s' "$project_name" | tr '[:upper:]' '[:lower:]'
}

saved_env_file() {
  local candidate
  if [[ -n "${CNTXT_ENV_FILE:-}" ]]; then
    candidate="$CNTXT_ENV_FILE"
    [[ "$candidate" == /* ]] || candidate="$ROOT_DIR/$candidate"
    [[ -f "$candidate" ]] || fail "CNTXT_ENV_FILE does not exist; restore the selected installation configuration before continuing."
    printf '%s\n' "$candidate"
    return
  fi
  if [[ -f "$ROOT_DIR/.env" ]]; then
    printf '%s\n' "$ROOT_DIR/.env"
    return
  fi
  local candidates=()
  for candidate in "$ROOT_DIR"/.env.*; do
    [[ -f "$candidate" ]] || continue
    [[ "$candidate" == "$ROOT_DIR/.env.example" ]] && continue
    candidates+=("$candidate")
  done
  if (( ${#candidates[@]} == 1 )); then
    printf '%s\n' "${candidates[0]}"
  elif (( ${#candidates[@]} > 1 )); then
    fail "Multiple environment files exist. Select the installation configuration with CNTXT_ENV_FILE."
  else
    return 1
  fi
}

read_saved_env_value() {
  local key="$1" file="$2" value
  value="$(awk -v key="$key" 'index($0, key "=") == 1 { print substr($0, length(key) + 2); count++ } END { if (count > 1) exit 2 }' "$file")" ||
    return 2
  printf '%s\n' "$value"
}

resolve_compose_configuration() {
  local env_file="" candidate saved_compose="" saved_database_url="" saved_postgres_password=""
  local has_internal_password=0 has_database_url=0
  local candidates=()
  if [[ -n "${CNTXT_ENV_FILE:-}" || -f "$ROOT_DIR/.env" ]]; then
    env_file="$(saved_env_file)" ||
      fail "Could not select the saved installation environment file; restore the original configuration before continuing."
  else
    for candidate in "$ROOT_DIR"/.env.*; do
      [[ -f "$candidate" && "$candidate" != "$ROOT_DIR/.env.example" ]] || continue
      candidates+=("$candidate")
    done
    (( ${#candidates[@]} <= 1 )) ||
      fail "Multiple environment files exist. Select the installation configuration with CNTXT_ENV_FILE."
    (( ${#candidates[@]} == 0 )) || env_file="${candidates[0]}"
  fi

  if [[ -n "$env_file" ]]; then
    saved_compose="$(read_saved_env_value CNTXT_COMPOSE_FILE "$env_file")" ||
      fail "The saved installation mode is ambiguous; configuration was not changed."
    if [[ -z "$saved_compose" ]]; then
      has_internal_password="$(grep -c '^POSTGRES_PASSWORD=' "$env_file" || true)"
      has_database_url="$(grep -c '^DATABASE_URL=' "$env_file" || true)"
      if (( has_internal_password > 0 )); then
        saved_compose=docker-compose.yml
      elif (( has_database_url > 0 )); then
        saved_compose=docker-compose.external.yml
      fi
    fi
    [[ -n "$saved_compose" ]] ||
      fail "The saved installation mode is missing or cannot be identified; restore the original configuration before continuing."
    [[ "$saved_compose" == docker-compose.yml || "$saved_compose" == docker-compose.external.yml ]] ||
      fail "The saved installation mode is invalid; refusing to select a different database."
    if [[ -n "${CNTXT_COMPOSE_FILE:-}" && "$CNTXT_COMPOSE_FILE" != "$saved_compose" ]]; then
      fail "CNTXT_COMPOSE_FILE conflicts with the saved installation mode; refusing to switch databases."
    fi
    COMPOSE_FILE="$saved_compose"
    saved_database_url="$(read_saved_env_value DATABASE_URL "$env_file")" ||
      fail "The saved database configuration is ambiguous; no database changes were made."
    if [[ "$saved_database_url" == \'*\' ]]; then
      saved_database_url="${saved_database_url:1:${#saved_database_url}-2}"
    fi
    [[ -n "$saved_database_url" ]] ||
      fail "The saved database URL is missing; restore the original configuration before continuing."
    if [[ -n "${CNTXT_DATABASE_URL:-}" && "$CNTXT_DATABASE_URL" != "$saved_database_url" ]]; then
      fail "CNTXT_DATABASE_URL conflicts with the saved database; refusing to switch databases."
    fi
    if [[ "$COMPOSE_FILE" == docker-compose.external.yml ]]; then
      validate_external_database_url "$saved_database_url" ||
        fail "The saved external database URL is invalid; restore the original configuration before continuing."
      export CNTXT_DATABASE_URL="$saved_database_url"
    else
      saved_postgres_password="$(read_saved_env_value POSTGRES_PASSWORD "$env_file")" ||
        fail "The saved internal database credentials are ambiguous; no database changes were made."
      [[ -n "$saved_postgres_password" ]] ||
        fail "The saved internal database password is missing; restore the original configuration before continuing."
    fi
    export DATABASE_URL="$saved_database_url"
  fi
  [[ "$COMPOSE_FILE" == docker-compose.yml || "$COMPOSE_FILE" == docker-compose.external.yml ]] ||
    fail "CNTXT_COMPOSE_FILE must select docker-compose.yml or docker-compose.external.yml."
}

detect_installation_state() {
  local env_file
  if [[ -f "$INSTALL_MARKER" ]]; then
    case "$(cat "$INSTALL_MARKER")" in
      initializing) printf 'interrupted\n' ;;
      complete) printf 'complete\n' ;;
      *) printf 'interrupted\n' ;;
    esac
    return
  fi
  if [[ -e "$ROOT_DIR/.env" ]]; then
    printf 'interrupted\n'
    return
  fi
  for env_file in "$ROOT_DIR"/.env.*; do
    [[ -e "$env_file" ]] || continue
    [[ "$env_file" == "$ROOT_DIR/.env.example" ]] && continue
    printf 'interrupted\n'
    return
  done

  command -v docker >/dev/null 2>&1 || fail "Docker is required to safely detect installation state."
  docker info >/dev/null 2>&1 || fail "Docker is unavailable; refusing to assume this is a fresh installation."

  local artifacts project_name
  project_name="$(compose_project_name)"
  artifacts="$(
    {
      docker volume ls --quiet --filter "label=com.docker.compose.project=$project_name" \
        --filter label=com.docker.compose.volume=cntxt-postgres
      docker volume ls --quiet --filter "label=com.docker.compose.project=$project_name" \
        --filter label=com.docker.compose.volume=cntxt-branding
      docker volume ls --quiet --filter "label=com.docker.compose.project=$project_name" \
        --filter label=com.docker.compose.volume=cntxt-auth-secret
      docker ps --all --quiet \
        --filter "label=com.docker.compose.project=$project_name" \
        --filter "label=com.docker.compose.project.working_dir=$ROOT_DIR"
    } 2>/dev/null
  )" || fail "Could not inspect Docker volumes and containers; refusing to assume a fresh installation."

  if [[ -n "$artifacts" ]]; then
    printf 'interrupted\n'
  elif [[ "$COMPOSE_FILE" == "docker-compose.external.yml" ]]; then
    [[ -n "${CNTXT_DATABASE_URL:-}" ]] ||
      fail "External PostgreSQL state cannot be detected without CNTXT_DATABASE_URL; refusing to assume a fresh installation."
    local inspection version initialized
    inspection="$(inspect_external_database)" ||
      fail "Could not inspect the external database. Check connectivity and retry; no database changes were made."
    IFS='|' read -r version initialized <<<"$inspection"
    [[ "$version" == 19 ]] ||
      fail "CNTXT requires PostgreSQL 19.x; refusing to continue with the selected external database."
    if [[ "$initialized" == t ]]; then printf 'interrupted\n'; else printf 'fresh\n'; fi
  else
    printf 'fresh\n'
  fi
}

inspect_external_database() {
  local inspection
  inspection="$(
    DATABASE_URL="$CNTXT_DATABASE_URL" compose run --rm --no-deps --entrypoint sh database-inspection -c \
      'psql "$DATABASE_URL" -XAtq -c "SELECT current_setting('\''server_version_num'\'')::integer / 10000, EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = '\''cntxt'\'') OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname <> '\''information_schema'\'' AND n.nspname NOT LIKE '\''pg_%'\'' AND c.relkind IN ('\''r'\'','\''p'\'','\''v'\'','\''m'\'','\''S'\'','\''f'\''))"'
  )" 2>/dev/null || return 1
  [[ "$inspection" =~ ^([0-9]+)\|([tf])$ ]] || return 1
  printf '%s|%s\n' "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}"
}

validate_external_database_url() {
  [[ "$1" =~ ^postgres(ql)?://([^@/[:space:]?#]+@)?(\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9.-]+)(:[0-9]{1,5})?/[^/?#[:space:]]+(\?[^[:space:]#]*)?$ ]] &&
    [[ "$1" != *"'"* && "$1" != *\\* ]]
}

mask_database_connection() {
  printf '%s://***:***@<server>/<database>\n' "${1%%://*}"
}

validate_external_database() {
  local inspection version initialized
  validate_external_database_url "$CNTXT_DATABASE_URL" ||
    fail "The external database URL is invalid; enter a PostgreSQL connection URL without spaces or fragments."
  inspection="$(inspect_external_database)" ||
    fail "Could not connect to or inspect the external PostgreSQL server. Check the URL and connectivity; no configuration or database changes were made."
  IFS='|' read -r version initialized <<<"$inspection"
  [[ "$version" == 19 ]] ||
    fail "CNTXT requires PostgreSQL 19.x for external installations; no configuration or database changes were made."
  [[ "$initialized" == f ]] ||
    fail "The target database contains CNTXT state or existing user objects; fresh installation is blocked."
}

write_installation_state() {
  local state="$1" temporary_marker
  temporary_marker="$(mktemp "$INSTALL_MARKER.XXXXXX")" ||
    fail "Could not persist installation state; configuration is preserved."
  printf '%s\n' "$state" >"$temporary_marker"
  chmod 600 "$temporary_marker"
  mv -f -- "$temporary_marker" "$INSTALL_MARKER"
}

inspect_database_state() {
  local result
  result="$(
    compose run --rm --no-deps --entrypoint node migrate --input-type=module -e '
      import pg from "pg";
      const pool = new pg.Pool({
        connectionString: process.env.DATABASE_URL,
        connectionTimeoutMillis: 5000
      });
      try {
        const inspection = await pool.query(`
          SELECT
            EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = '\''cntxt'\'') AS schema_exists,
            to_regclass('\''cntxt.schema_migrations'\'') IS NOT NULL AS migration_ledger_exists,
            to_regclass('\''cntxt.admin_users'\'') IS NOT NULL AS admin_table_exists,
            EXISTS (
              SELECT 1 FROM pg_class c
              JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname <> '\''information_schema'\''
                AND n.nspname NOT LIKE '\''pg_%'\''
                AND c.relkind IN ('\''r'\'','\''p'\'','\''v'\'','\''m'\'','\''S'\'','\''f'\'')
            ) AS has_user_objects
        `);
        const state = inspection.rows[0];
        let hasAdministrator = false;
        if (state.admin_table_exists) {
          const administrators = await pool.query("SELECT EXISTS (SELECT 1 FROM cntxt.admin_users) AS present");
          hasAdministrator = administrators.rows[0].present;
        }
        process.stdout.write([
          state.schema_exists,
          state.migration_ledger_exists,
          state.admin_table_exists,
          hasAdministrator,
          state.has_user_objects
        ].map(value => value ? "1" : "0").join(","));
      } finally {
        await pool.end();
      }
    '
  )" || return 1
  [[ "$result" =~ ^[01],[01],[01],[01],[01]$ ]] || return 1
  printf '%s\n' "$result"
}

validate_public_url() {
  local value="$1"
  [[ "$value" =~ ^https?://[^/[:space:]?#@]+/?$ ]] || return 1
  [[ "$value" == https://* ]] && return 0
  [[ "$value" =~ ^http://(localhost|127\.0\.0\.1|\[::1\])(:[0-9]{1,5})?/?$ ]]
}

validate_email() {
  [[ "$1" =~ ^[A-Za-z0-9.!#\$%\'*+/=?^\`{|}~-]+@[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+$ ]]
}

require_compose_prerequisites() {
  command -v docker >/dev/null 2>&1 || fail "Install Docker Engine and Docker Compose v2 first."
  docker compose version >/dev/null 2>&1 || fail "Docker Compose v2 is required."
  docker info >/dev/null 2>&1 || fail "Docker is installed but its daemon is unavailable."
  [[ -f "$ROOT_DIR/$COMPOSE_FILE" ]] || fail "Compose file not found: $COMPOSE_FILE"
}

require_install_prerequisites() {
  require_compose_prerequisites
  command -v openssl >/dev/null 2>&1 || fail "OpenSSL is required to generate database credentials."
}

ask_value() {
  local label="$1" result_name="$2" value
  while true; do
    read -r -p "$label: " value
    if [[ "$value" == ":back" ]]; then
      printf -v "$result_name" '%s' ':back'
      return
    fi
    printf -v "$result_name" '%s' "$value"
    return
  done
}

fresh_wizard() {
  local public_url="${CNTXT_PUBLIC_URL:-}" admin_email="${CNTXT_ADMIN_EMAIL:-}"
  local admin_name="${CNTXT_ADMIN_NAME:-}" admin_password="${CNTXT_ADMIN_PASSWORD:-}"
  local external_database_url="${CNTXT_DATABASE_URL:-}"
  local public_url_default="${CNTXT_PUBLIC_URL:-http://localhost:8080}"
  local admin_name_default="${CNTXT_ADMIN_NAME:-CNTXT Administrator}"
  local password_confirmation database_password database_url question_count=5

  require_install_prerequisites
  [[ ! -e "$ROOT_DIR/.env" ]] || fail ".env already exists; refusing to overwrite installation configuration."
  printf '%s\n' \
    "CNTXT fresh installation" \
    "This creates a new database volume and initializes the first administrator." \
    "Existing Docker data is never removed. If you have an existing installation, use the management menu."

  if [[ ! -t 0 ]]; then
    [[ "${CNTXT_INSTALL_CONFIRM:-}" == "yes" ]] ||
      fail "Non-interactive installation requires CNTXT_INSTALL_CONFIRM=yes."
    [[ -n "$public_url" && -n "$admin_email" && -n "$admin_name" && -n "$admin_password" ]] ||
      fail "Set CNTXT_PUBLIC_URL, CNTXT_ADMIN_EMAIL, CNTXT_ADMIN_NAME, and CNTXT_ADMIN_PASSWORD."
    if [[ "$COMPOSE_FILE" == "docker-compose.external.yml" ]]; then
      [[ -n "$external_database_url" ]] || fail "Set CNTXT_DATABASE_URL for an external PostgreSQL installation."
    fi
  else
    printf '\nPrerequisites: Docker Compose v2, BuildKit, and OpenSSL.\n'
    printf 'The installer builds images, initializes PostgreSQL, runs migrations, creates your first administrator, and checks health.\n\n'
    local step=1 input
    while (( step <= question_count )); do
      case "$step" in
        1)
          ask_value "Canonical public URL [$public_url_default] (Enter to accept; HTTPS for public URLs, :back to revisit)" input
          if [[ "$input" == ":back" ]]; then
            printf 'This is the first question.\n'
            continue
          fi
          input="${input:-$public_url_default}"
          if ! validate_public_url "$input"; then
            printf 'Enter an HTTPS origin without a path. HTTP is allowed only for localhost.\n'
            continue
          fi
          public_url="${input%/}"
          ;;
        2)
          ask_value "Initial administrator institutional email (:back to previous question)" input
          if [[ "$input" == ":back" ]]; then step=1; continue; fi
          if ! validate_email "$input"; then
            printf 'Enter a valid institutional email address.\n'
            continue
          fi
          admin_email="${input,,}"
          ;;
        3)
          ask_value "Initial administrator display name [$admin_name_default] (Enter to accept; :back to previous question)" input
          if [[ "$input" == ":back" ]]; then step=2; continue; fi
          input="${input:-$admin_name_default}"
          if [[ -z "${input//[[:space:]]/}" || ${#input} -gt 200 ]]; then
            printf 'The display name must contain 1–200 characters.\n'
            continue
          fi
          admin_name="$input"
          ;;
        4)
          read -r -s -p "Initial administrator password (12–128 characters; :back to previous question): " input
          printf '\n'
          if [[ "$input" == ":back" ]]; then step=3; continue; fi
          if (( ${#input} < 12 || ${#input} > 128 )); then
            printf 'Use a password between 12 and 128 characters.\n'
            continue
          fi
          admin_password="$input"
          read -r -s -p "Confirm administrator password: " password_confirmation
          printf '\n'
          if [[ "$admin_password" != "$password_confirmation" ]]; then
            printf 'Passwords do not match. Enter the password again.\n'
            admin_password=""
            continue
          fi
          ;;
        5)
          printf 'Database selection:\n  1. PostgreSQL managed by CNTXT (recommended)\n  2. Use an existing PostgreSQL server\n'
          read -r -p "Select database [1; press Enter for the recommended CNTXT-managed option]: " input
          input="${input:-1}"
          if [[ "$input" == ":back" ]]; then step=4; continue; fi
          case "$input" in
            1)
              COMPOSE_FILE=docker-compose.yml
              external_database_url=""
              ;;
            2)
              COMPOSE_FILE=docker-compose.external.yml
              if [[ -z "$external_database_url" ]]; then
                read -r -s -p "PostgreSQL connection URL (input hidden): " external_database_url
                printf '\n'
              fi
              if ! validate_external_database_url "$external_database_url"; then
                printf 'Enter a valid PostgreSQL connection URL; the value is not displayed.\n'
                external_database_url=""
                continue
              fi
              ;;
            *)
              printf "Choose 1 or 2 (or :back to revisit the administrator password).\n"
              continue
              ;;
          esac
          ;;
      esac
      ((step += 1))
    done
  fi

  validate_public_url "$public_url" || fail "CNTXT_PUBLIC_URL is invalid."
  validate_email "$admin_email" || fail "CNTXT_ADMIN_EMAIL is invalid."
  [[ -n "${admin_name//[[:space:]]/}" && ${#admin_name} -le 200 ]] || fail "CNTXT_ADMIN_NAME must be 1–200 characters."
  (( ${#admin_password} >= 12 && ${#admin_password} <= 128 )) ||
    fail "CNTXT_ADMIN_PASSWORD must be between 12 and 128 characters."
  if [[ "$COMPOSE_FILE" == "docker-compose.external.yml" ]]; then
    CNTXT_DATABASE_URL="$external_database_url"
    validate_external_database
  fi

  printf '\nConfiguration review\n'
  printf '  Public URL: %s\n' "$public_url"
  printf '  Administrator: %s (%s)\n' "$admin_name" "$admin_email"
  if [[ "$COMPOSE_FILE" == "docker-compose.external.yml" ]]; then
    printf '  Database: external PostgreSQL 19.x (URL: %s)\n' "$(mask_database_connection "$external_database_url")"
  else
    printf '  Database: PostgreSQL managed by CNTXT (recommended)\n'
    printf '  Database password: generated automatically\n'
  fi
  printf '  Authentication secret: generated and persisted by CNTXT\n'
  printf '  Administrator password: ********\n\n'

  if [[ -t 0 ]]; then
    local confirmation
    while true; do
      read -r -p "Type 'yes' to create this installation, 'edit' to review answers, or 'no' to cancel: " confirmation
      case "$confirmation" in
        yes) break ;;
        edit) unset CNTXT_PUBLIC_URL CNTXT_ADMIN_EMAIL CNTXT_ADMIN_NAME CNTXT_ADMIN_PASSWORD; exec "$ROOT_DIR/install.sh" install ;;
        no) fail "Installation cancelled; no files or database have been changed." ;;
        *) printf "Enter 'yes', 'edit', or 'no'.\n" ;;
      esac
    done
  else
    [[ "${CNTXT_INSTALL_CONFIRM:-}" == "yes" ]] || fail "Set CNTXT_INSTALL_CONFIRM=yes to confirm installation."
  fi

  [[ ! -e "$ROOT_DIR/.env" ]] || fail ".env appeared during setup; refusing to overwrite it."
  if [[ "$COMPOSE_FILE" == "docker-compose.external.yml" ]]; then
    database_url="$external_database_url"
    database_password=""
  else
    database_password="$(openssl rand -hex 32)" || fail "Could not generate database credentials."
    database_url="postgresql://cntxt:${database_password}@db:5432/cntxt"
  fi
  local temporary_env
  temporary_env="$(mktemp "$ROOT_DIR/.env.XXXXXX")"
  chmod 600 "$temporary_env"
  if [[ "$COMPOSE_FILE" == "docker-compose.external.yml" ]]; then
    cat >"$temporary_env" <<EOF
CNTXT_COMPOSE_FILE=$COMPOSE_FILE
DATABASE_URL='$database_url'
PUBLIC_URL=$public_url
PORT=${PORT:-3000}
WEB_PORT=${WEB_PORT:-8080}
EOF
  else
    cat >"$temporary_env" <<EOF
CNTXT_COMPOSE_FILE=$COMPOSE_FILE
POSTGRES_DB=cntxt
POSTGRES_USER=cntxt
POSTGRES_PASSWORD=$database_password
DATABASE_URL=$database_url
PUBLIC_URL=$public_url
PORT=${PORT:-3000}
WEB_PORT=${WEB_PORT:-8080}
EOF
  fi
  if ! ln "$temporary_env" "$ROOT_DIR/.env"; then
    rm -f -- "$temporary_env"
    fail ".env already exists; refusing to overwrite installation configuration."
  fi
  rm -f -- "$temporary_env"
  chmod 600 "$ROOT_DIR/.env"
  unset database_password database_url
  write_installation_state initializing

  resume_interrupted_install "$admin_email" "$admin_name" "$admin_password" fresh
  unset admin_password password_confirmation
}

assert_database_uninitialized() {
  local state schema_exists has_user_objects
  state="$(inspect_database_state)" ||
    fail "Could not verify the target database is uninitialized. No migration or bootstrap was run."
  IFS=, read -r schema_exists _ _ _ has_user_objects <<<"$state"
  if [[ "$schema_exists" == 1 || "$has_user_objects" == 1 ]]; then
    fail "The target database already contains CNTXT state or user objects; fresh initialization was blocked. Verify the saved DATABASE_URL and retry ./install.sh install only when it points to the intended database."
  fi
}

collect_bootstrap_credentials() {
  local email="${1:-${CNTXT_ADMIN_EMAIL:-}}"
  local name="${2:-${CNTXT_ADMIN_NAME:-}}"
  local password="${3:-${CNTXT_ADMIN_PASSWORD:-}}"

  if [[ -t 0 ]]; then
    [[ -n "$email" ]] || read -r -p "Initial administrator email: " email
    [[ -n "$name" ]] || read -r -p "Initial administrator display name: " name
    if [[ -z "$password" ]]; then
      read -r -s -p "Temporary administrator password (12–128 characters): " password
      printf '\n'
    fi
  else
    [[ -n "$email" && -n "$name" && -n "$password" ]] ||
      fail "No administrator exists. Set CNTXT_ADMIN_EMAIL, CNTXT_ADMIN_NAME, and CNTXT_ADMIN_PASSWORD, then retry ./install.sh install."
  fi
  validate_email "$email" || fail "Set a valid CNTXT_ADMIN_EMAIL before retrying ./install.sh install."
  [[ -n "${name//[[:space:]]/}" && ${#name} -le 200 ]] ||
    fail "Set CNTXT_ADMIN_NAME (1–200 characters) before retrying ./install.sh install."
  (( ${#password} >= 12 && ${#password} <= 128 )) ||
    fail "Set CNTXT_ADMIN_PASSWORD (12–128 characters) before retrying ./install.sh install."

  INSTALL_BOOTSTRAP_EMAIL="$email"
  INSTALL_BOOTSTRAP_NAME="$name"
  INSTALL_BOOTSTRAP_PASSWORD="$password"
}

resume_interrupted_install() {
  local admin_email="${1:-}" admin_name="${2:-}" admin_password="${3:-}"
  local installation_mode="${4:-resume}"
  local database_state schema_exists migration_ledger_exists admin_table_exists has_admin has_user_objects

  saved_env_file >/dev/null ||
    fail "Interrupted installation detected, but its .env is missing. Restore the original configuration before running ./install.sh install."
  require_install_prerequisites
  write_installation_state initializing
  printf 'Building CNTXT images...\n'
  compose build || fail "Image build failed. Configuration is preserved; retry with ./install.sh install."

  if [[ "$COMPOSE_FILE" == "docker-compose.yml" ]]; then
    compose up -d --wait db || fail "PostgreSQL did not become healthy. Data and configuration are preserved; retry ./install.sh install."
  fi
  if [[ "$installation_mode" == fresh ]]; then
    assert_database_uninitialized
  fi

  database_state="$(inspect_database_state)" ||
    fail "Could not inspect PostgreSQL safely. No migrations or administrator bootstrap were run; check connectivity and retry ./install.sh install."
  IFS=, read -r schema_exists migration_ledger_exists admin_table_exists has_admin has_user_objects <<<"$database_state"
  if [[ "$schema_exists" == 0 && "$has_user_objects" == 1 ]]; then
    fail "The target database contains existing user objects but no CNTXT schema. Refusing initialization; restore the intended database configuration before retrying."
  fi

  printf 'Applying database migrations...\n'
  compose run --rm migrate || fail "Migration failed. No volumes or configuration were removed; inspect logs and retry ./install.sh install."
  database_state="$(inspect_database_state)" ||
    fail "Could not verify database migrations. Configuration and data are preserved; retry ./install.sh install."
  IFS=, read -r schema_exists migration_ledger_exists admin_table_exists has_admin _ <<<"$database_state"
  [[ "$schema_exists" == 1 && "$migration_ledger_exists" == 1 && "$admin_table_exists" == 1 ]] ||
    fail "Database migrations did not create the expected CNTXT schema. No administrator bootstrap was run; inspect logs and retry ./install.sh install."

  if [[ "$has_admin" == 0 ]]; then
    collect_bootstrap_credentials "$admin_email" "$admin_name" "$admin_password"
    printf 'Creating the initial administrator through the one-time secure bootstrap...\n'
    AUTH_BOOTSTRAP_PASSWORD="$INSTALL_BOOTSTRAP_PASSWORD" compose --profile admin-bootstrap run --rm admin-bootstrap \
      "$INSTALL_BOOTSTRAP_EMAIL" "$INSTALL_BOOTSTRAP_NAME" ||
      fail "Administrator bootstrap failed. Configuration and data are preserved; retry ./install.sh install with administrator credentials if no account was created."
    unset INSTALL_BOOTSTRAP_PASSWORD
    database_state="$(inspect_database_state)" ||
      fail "Could not verify administrator bootstrap. Configuration and data are preserved; inspect administrator status before retrying ./install.sh install."
    IFS=, read -r _ _ _ has_admin _ <<<"$database_state"
    [[ "$has_admin" == 1 ]] ||
      fail "No administrator was found after bootstrap. Configuration and data are preserved; retry ./install.sh install."
  else
    printf 'An administrator already exists; one-time bootstrap was skipped.\n'
  fi

  printf 'Starting application services and waiting for health checks...\n'
  compose up -d --wait api web ||
    fail "Application health checks failed. Configuration and database are preserved; inspect status/logs and retry ./install.sh install."
  write_installation_state complete
  printf '\nCNTXT installation is ready.\n'
  [[ -n "$admin_email" ]] && printf 'Sign in with %s and the password established for that account.\n' "$admin_email"
  printf 'Local application URL: http://localhost:%s\n' "${WEB_PORT:-8080}"
}

require_existing_installation() {
  [[ "$(detect_installation_state)" == complete ]] ||
    fail "No fully initialized installation was detected. Use ./install.sh install to resume initialization."
  saved_env_file >/dev/null ||
    fail "Existing CNTXT data was detected but .env is missing. Restore the original configuration before management; fresh setup is blocked."
  require_compose_prerequisites
}

update_installation() {
  require_existing_installation
  saved_env_file >/dev/null || fail "Restore the original installation configuration before updating."
  printf 'Updating application images and applying pending migrations. Existing data, .env, credentials, and administrator accounts are preserved.\n'
  compose build || fail "Image build failed. The running installation was not changed; retry ./install.sh update."
  if [[ "$COMPOSE_FILE" == "docker-compose.yml" ]]; then
    compose up -d --wait db || fail "PostgreSQL is not healthy. No data or volumes were removed."
  fi
  compose run --rm migrate || fail "Migration failed. Application services were not restarted; inspect logs and retry ./install.sh update."
  compose up -d --wait api web || fail "Application did not become healthy. Data and configuration are preserved; inspect logs and retry."
  write_installation_state complete
  compose ps --all
}

bootstrap_administrator() {
  require_existing_installation
  saved_env_file >/dev/null || fail "Restore the existing installation configuration before attempting administrator bootstrap."
  local email="${CNTXT_ADMIN_EMAIL:-}" name="${CNTXT_ADMIN_NAME:-}" password="${CNTXT_ADMIN_PASSWORD:-}"
  if [[ -t 0 ]]; then
    read -r -p "Initial administrator email: " email
    read -r -p "Initial administrator display name: " name
    read -r -s -p "Temporary administrator password (12–128 characters): " password
    printf '\n'
  fi
  validate_email "$email" || fail "Set a valid CNTXT_ADMIN_EMAIL."
  [[ -n "${name//[[:space:]]/}" && ${#name} -le 200 ]] || fail "Set CNTXT_ADMIN_NAME (1–200 characters)."
  (( ${#password} >= 12 && ${#password} <= 128 )) || fail "Set CNTXT_ADMIN_PASSWORD (12–128 characters)."
  local database_state admin_table_exists has_admin
  database_state="$(inspect_database_state)" ||
    fail "Could not verify database initialization; administrator bootstrap was not run."
  IFS=, read -r _ _ admin_table_exists has_admin _ <<<"$database_state"
  [[ "$admin_table_exists" == 1 ]] || fail "Database migrations must complete before administrator bootstrap."
  [[ "$has_admin" == 0 ]] || fail "An administrator already exists; one-time bootstrap was not run."
  AUTH_BOOTSTRAP_PASSWORD="$password" compose --profile admin-bootstrap run --rm admin-bootstrap "$email" "$name"
  unset password
}

management_menu() {
  [[ -t 0 ]] || fail "Choose an explicit command in non-interactive use (update, start, stop, restart, status, or logs)."
  printf '%s\n' 'CNTXT — Installation and Management' '' 'Existing installation detected.'
  while true; do
    printf '\n  1. Update application\n  2. Manage administrator accounts\n  3. Change installation configuration\n  4. Start application\n  5. Stop application\n  6. Restart application\n  7. View application status\n  8. View application logs\n  9. Retry initial administrator setup\n  10. Exit\n\n'
    read -r -p "Select an option: " choice
    case "$choice" in
      1) run_management_action "Update application" update_installation ;;
      2) run_management_action "Administrator management" manage_administrator_accounts ;;
      3) run_management_action "Installation configuration" manage_installation_configuration ;;
      4) run_management_action "Start application" manage_start_application ;;
      5) run_management_action "Stop application" manage_stop_application ;;
      6) run_management_action "Restart application" manage_restart_application ;;
      7) run_management_action "Application status" manage_application_status ;;
      8) run_management_action "Application logs" manage_application_logs ;;
      9) run_management_action "Initial administrator setup" bootstrap_administrator ;;
      10) return ;;
      *) printf 'Choose an option from 1 to 10.\n' ;;
    esac
  done
}

run_management_action() {
  local description="$1"
  shift
  if ( set -e; "$@" ); then
    return 0
  fi
  printf '%s failed; returning to the management menu. Review the error above and retry or choose another action.\n' \
    "$description" >&2
}

manage_administrator_accounts() {
  require_existing_installation
  compose run --rm --no-deps -e CNTXT_OPERATOR_EMAIL -e CNTXT_ADMIN_ACTION -e CNTXT_ADMIN_EMAIL \
    -e CNTXT_ADMIN_NAME -e CNTXT_NEW_ADMIN_PASSWORD -e CNTXT_TARGET_EMAIL -e CNTXT_CONFIRM \
    --entrypoint node api apps/api/dist/installation-management.js admins
}

manage_installation_configuration() {
  require_existing_installation
  compose run --rm --no-deps -e CNTXT_OPERATOR_EMAIL -e CNTXT_PUBLIC_URL -e CNTXT_CONFIRM \
    --entrypoint node api apps/api/dist/installation-management.js configuration
  restart_api
}

manage_start_application() {
  require_existing_installation
  start_application
}

manage_stop_application() {
  require_existing_installation
  if [[ "$COMPOSE_FILE" == "docker-compose.external.yml" ]]; then
    compose stop api web
  else
    compose stop db api web
  fi
}

manage_restart_application() {
  require_existing_installation
  restart_application
}

manage_application_status() {
  require_existing_installation
  compose ps --all
}

manage_application_logs() {
  require_existing_installation
  if [[ "$COMPOSE_FILE" == "docker-compose.external.yml" ]]; then
    compose logs --tail=100 migrate api web
  else
    compose logs --tail=100 db migrate api web
  fi
}

main() {
  local state command="${1:-}"
  [[ $# -eq 0 ]] || shift
  resolve_compose_configuration
  if [[ "$COMPOSE_FILE" == "docker-compose.external.yml" && -z "${CNTXT_DATABASE_URL:-}" ]] &&
    ! saved_env_file >/dev/null 2>&1; then
    if [[ -t 0 ]]; then
      read -r -s -p "External PostgreSQL DATABASE_URL (used only for read-only installation detection): " CNTXT_DATABASE_URL
      printf '\n'
      export CNTXT_DATABASE_URL
    else
      fail "Set CNTXT_DATABASE_URL to detect external installation state safely."
    fi
  fi
  state="$(detect_installation_state)"

  if [[ -z "$command" ]]; then
    if [[ "$state" == fresh ]]; then
      fresh_wizard
    elif [[ "$state" == interrupted ]]; then
      if [[ -t 0 ]]; then
        resume_interrupted_install
      else
        fail "Interrupted installation detected. Retry safely with ./install.sh install."
      fi
    else
      management_menu
    fi
    return
  fi

  case "$command" in
    install)
      if [[ "$state" == fresh ]]; then
        fresh_wizard
      elif [[ "$state" == interrupted ]]; then
        resume_interrupted_install
      else
        fail "A fully initialized installation already exists. Use ./install.sh update instead of reinstalling."
      fi
      ;;
    update|upgrade)
      [[ "$state" == complete ]] || fail "No fully initialized installation detected. Use ./install.sh install to resume initialization."
      update_installation
      ;;
    bootstrap) bootstrap_administrator ;;
    start) require_existing_installation; start_application ;;
    stop)
      require_existing_installation
      if [[ "$COMPOSE_FILE" == "docker-compose.external.yml" ]]; then compose stop api web; else compose stop db api web; fi
      ;;
    restart) require_existing_installation; restart_application ;;
    status) require_existing_installation; compose ps --all ;;
    logs)
      require_existing_installation
      if [[ "$COMPOSE_FILE" == "docker-compose.external.yml" ]]; then
        compose logs --tail="${CNTXT_LOG_TAIL:-100}" migrate api web
      else
        compose logs --tail="${CNTXT_LOG_TAIL:-100}" db migrate api web
      fi
      ;;
    admins)
      require_existing_installation
      compose run --rm --no-deps -e CNTXT_OPERATOR_EMAIL -e CNTXT_ADMIN_ACTION -e CNTXT_ADMIN_EMAIL \
        -e CNTXT_ADMIN_NAME -e CNTXT_NEW_ADMIN_PASSWORD -e CNTXT_TARGET_EMAIL -e CNTXT_CONFIRM \
        --entrypoint node api apps/api/dist/installation-management.js admins
      ;;
    configure)
      require_existing_installation
      compose run --rm --no-deps -e CNTXT_OPERATOR_EMAIL -e CNTXT_PUBLIC_URL -e CNTXT_CONFIRM \
        --entrypoint node api apps/api/dist/installation-management.js configuration
      restart_api
      ;;
    *)
      fail "Usage: ./install.sh [install|update|bootstrap|admins|configure|start|stop|restart|status|logs]"
      ;;
  esac
}

restart_api() {
  compose restart api
  wait_for_service_health api
  printf 'API health check passed.\n'
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  main "$@"
fi
