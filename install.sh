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
  compose start db api web
  wait_for_application
}

restart_application() {
  compose restart db api web
  wait_for_application
}

compose() {
  local env_file
  env_file="$(saved_env_file 2>/dev/null || true)"
  if [[ -n "$env_file" ]]; then
    docker compose --project-directory "$ROOT_DIR" --env-file "$env_file" --file "$ROOT_DIR/$COMPOSE_FILE" "$@"
  else
    docker compose --project-directory "$ROOT_DIR" --file "$ROOT_DIR/$COMPOSE_FILE" "$@"
  fi
}

saved_env_file() {
  local candidate
  if [[ -n "${CNTXT_ENV_FILE:-}" ]]; then
    candidate="$CNTXT_ENV_FILE"
    [[ "$candidate" == /* ]] || candidate="$ROOT_DIR/$candidate"
    [[ -f "$candidate" ]] || return 1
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

detect_installation_state() {
  local env_file
  if [[ -e "$ROOT_DIR/.env" || -e "$INSTALL_MARKER" ]]; then
    printf 'existing\n'
    return
  fi
  for env_file in "$ROOT_DIR"/.env.*; do
    [[ -e "$env_file" ]] || continue
    [[ "$env_file" == "$ROOT_DIR/.env.example" ]] && continue
    printf 'existing\n'
    return
  done

  command -v docker >/dev/null 2>&1 || fail "Docker is required to safely detect installation state."
  docker info >/dev/null 2>&1 || fail "Docker is unavailable; refusing to assume this is a fresh installation."

  local artifacts
  artifacts="$(
    {
      docker volume ls --quiet --filter label=com.docker.compose.volume=cntxt-postgres
      docker volume ls --quiet --filter label=com.docker.compose.volume=cntxt-branding
      docker volume ls --quiet --filter label=com.docker.compose.volume=cntxt-auth-secret
      docker ps --all --quiet --filter "label=com.docker.compose.project.working_dir=$ROOT_DIR"
    } 2>/dev/null
  )" || fail "Could not inspect Docker volumes and containers; refusing to assume a fresh installation."

  if [[ -n "$artifacts" ]]; then
    printf 'existing\n'
  elif [[ "$COMPOSE_FILE" == "docker-compose.external.yml" ]]; then
    [[ -n "${CNTXT_DATABASE_URL:-}" ]] ||
      fail "External PostgreSQL state cannot be detected without CNTXT_DATABASE_URL; refusing to assume a fresh installation."
    local initialized
    initialized="$(inspect_external_database)" ||
      fail "Could not inspect the external database. Check connectivity and retry; no database changes were made."
    if [[ "$initialized" == true ]]; then printf 'existing\n'; else printf 'fresh\n'; fi
  else
    printf 'fresh\n'
  fi
}

inspect_external_database() {
  local initialized
  initialized="$(
    DATABASE_URL="$CNTXT_DATABASE_URL" docker run --rm --network host --env DATABASE_URL \
      --entrypoint sh postgres:19.0-alpine3.24 -c \
      'psql "$DATABASE_URL" -XAtq -c "SELECT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = '\''cntxt'\'')"'
  )" || return 1
  [[ "$initialized" == t ]] && printf 'true\n' || printf 'false\n'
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
  local password_confirmation database_password database_url question_count=4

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
          ask_value "Canonical public URL (HTTPS; e.g. https://cntxt.example.org, :back to revisit)" input
          if [[ "$input" == ":back" ]]; then
            printf 'This is the first question.\n'
            continue
          fi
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
          ask_value "Initial administrator display name (:back to previous question)" input
          if [[ "$input" == ":back" ]]; then step=2; continue; fi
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
      esac
      ((step += 1))
    done
  fi

  validate_public_url "$public_url" || fail "CNTXT_PUBLIC_URL is invalid."
  validate_email "$admin_email" || fail "CNTXT_ADMIN_EMAIL is invalid."
  [[ -n "${admin_name//[[:space:]]/}" && ${#admin_name} -le 200 ]] || fail "CNTXT_ADMIN_NAME must be 1–200 characters."
  (( ${#admin_password} >= 12 && ${#admin_password} <= 128 )) ||
    fail "CNTXT_ADMIN_PASSWORD must be between 12 and 128 characters."
  if [[ "$COMPOSE_FILE" == "docker-compose.external.yml" && ! "$external_database_url" =~ ^postgres(ql)?://[^[:space:]]+$ ]]; then
    fail "CNTXT_DATABASE_URL must be a PostgreSQL connection URL."
  fi
  if [[ "$COMPOSE_FILE" == "docker-compose.external.yml" ]]; then
    local initialized
    initialized="$(inspect_external_database)" ||
      fail "Could not inspect the external database. Check connectivity and retry; no configuration or database changes were made."
    [[ "$initialized" == false ]] ||
      fail "CNTXT already exists in this database; fresh installation is blocked. Restore its original configuration and use the management menu."
  fi

  printf '\nConfiguration review\n'
  printf '  Public URL: %s\n' "$public_url"
  printf '  Administrator: %s (%s)\n' "$admin_name" "$admin_email"
  if [[ "$COMPOSE_FILE" == "docker-compose.external.yml" ]]; then
    printf '  Database: externally managed PostgreSQL (connection string masked)\n'
  else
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
DATABASE_URL=$database_url
PUBLIC_URL=$public_url
PORT=3000
WEB_PORT=8080
EOF
  else
    cat >"$temporary_env" <<EOF
POSTGRES_DB=cntxt
POSTGRES_USER=cntxt
POSTGRES_PASSWORD=$database_password
DATABASE_URL=$database_url
PUBLIC_URL=$public_url
PORT=3000
WEB_PORT=8080
EOF
  fi
  if ! ln "$temporary_env" "$ROOT_DIR/.env"; then
    rm -f -- "$temporary_env"
    fail ".env already exists; refusing to overwrite installation configuration."
  fi
  rm -f -- "$temporary_env"
  chmod 600 "$ROOT_DIR/.env"
  unset database_password database_url

  run_fresh_install "$admin_email" "$admin_name" "$admin_password"
  unset admin_password password_confirmation
}

assert_database_uninitialized() {
  local code
  code="$(compose run --rm --no-deps --entrypoint node migrate --input-type=module -e \
    'import pg from "pg"; const p = new pg.Pool({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:5000}); try { const r=await p.query("SELECT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = $1) AS initialized", ["cntxt"]); if (r.rows[0].initialized) { console.error("CNTXT schema already exists; refusing fresh initialization."); process.exitCode=20; } } finally { await p.end(); }' \
    2>&1)" || {
    printf '%s\n' "$code" >&2
    fail "Could not verify the target database is uninitialized. No migration or bootstrap was run."
  }
}

run_fresh_install() {
  local admin_email="$1" admin_name="$2" admin_password="$3"
  printf 'Building CNTXT images...\n'
  compose build || fail "Image build failed. Configuration is preserved; retry with ./install.sh install."

  if [[ "$COMPOSE_FILE" == "docker-compose.yml" ]]; then
    compose up -d --wait db || fail "PostgreSQL did not become healthy. Data and configuration are preserved; retry installation."
  fi

  assert_database_uninitialized
  printf 'Applying database migrations...\n'
  compose run --rm migrate || fail "Migration failed. No volumes or configuration were removed; inspect logs and retry."

  printf 'Creating the initial administrator through the one-time secure bootstrap...\n'
  AUTH_BOOTSTRAP_PASSWORD="$admin_password" compose --profile admin-bootstrap run --rm admin-bootstrap \
    "$admin_email" "$admin_name" ||
    fail "Administrator bootstrap failed. Retry with: ./install.sh bootstrap (the operation is one-time and refuses existing administrators)."

  printf 'Starting application services and waiting for health checks...\n'
  compose up -d --wait api web || fail "Application health checks failed. Configuration and database are preserved; inspect status/logs and retry."
  touch "$INSTALL_MARKER"
  chmod 600 "$INSTALL_MARKER"
  printf '\nCNTXT is ready at %s\n' "$public_url"
  printf 'Sign in with %s and the password entered during installation.\n' "$admin_email"
  printf 'Local application URL: http://localhost:%s\n' "${WEB_PORT:-8080}"
}

require_existing_installation() {
  [[ "$(detect_installation_state)" == existing ]] ||
    fail "No existing installation was detected. Use ./install.sh install for a fresh installation."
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
  touch "$INSTALL_MARKER"
  chmod 600 "$INSTALL_MARKER"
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
      1) update_installation ;;
      2)
        require_existing_installation
        compose run --rm --no-deps -e CNTXT_OPERATOR_EMAIL -e CNTXT_ADMIN_ACTION -e CNTXT_ADMIN_EMAIL \
          -e CNTXT_ADMIN_NAME -e CNTXT_NEW_ADMIN_PASSWORD -e CNTXT_TARGET_EMAIL -e CNTXT_CONFIRM \
          --entrypoint node api apps/api/dist/installation-management.js admins
        ;;
      3)
        require_existing_installation
        compose run --rm --no-deps -e CNTXT_OPERATOR_EMAIL -e CNTXT_PUBLIC_URL -e CNTXT_CONFIRM \
          --entrypoint node api apps/api/dist/installation-management.js configuration
        restart_api
        ;;
      4) require_existing_installation; start_application ;;
      5) require_existing_installation; compose stop api web db ;;
      6) require_existing_installation; restart_application ;;
      7) require_existing_installation; compose ps --all ;;
      8) require_existing_installation; compose logs --tail=100 db migrate api web ;;
      9) bootstrap_administrator ;;
      10) return ;;
      *) printf 'Choose an option from 1 to 10.\n' ;;
    esac
  done
}

main() {
  local state command="${1:-}"
  [[ $# -eq 0 ]] || shift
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
    if [[ "$state" == fresh ]]; then fresh_wizard; else management_menu; fi
    return
  fi

  case "$command" in
    install)
      [[ "$state" == fresh ]] || fail "Existing installation detected; refusing fresh installation. Use ./install.sh update or the management menu."
      fresh_wizard
      ;;
    update|upgrade)
      [[ "$state" == existing ]] || fail "No existing installation detected."
      update_installation
      ;;
    bootstrap) bootstrap_administrator ;;
    start) require_existing_installation; start_application ;;
    stop) require_existing_installation; compose stop api web db ;;
    restart) require_existing_installation; restart_application ;;
    status) require_existing_installation; compose ps --all ;;
    logs) require_existing_installation; compose logs --tail="${CNTXT_LOG_TAIL:-100}" db migrate api web ;;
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
