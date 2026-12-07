#!/usr/bin/env bash
set -Eeuo pipefail

REPOSITORY_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/cntxt-installer-lifecycle.XXXXXX")"
RUN_ID="$(openssl rand -hex 8)"
EXTERNAL_NETWORK="cntxt-installer-${RUN_ID}"
EXTERNAL_DATABASE_CONTAINER="cntxt-installer-db-${RUN_ID}"
EXTERNAL_DATABASE_PASSWORD="$(openssl rand -hex 24)"
APP_IMAGE="cntxt-app:lifecycle-${RUN_ID}"
POSTGRES_IMAGE="cntxt-postgres:lifecycle-${RUN_ID}"
MIGRATION_PROJECT="cntxt-install-migrate-${RUN_ID}"
BOOTSTRAP_PROJECT="cntxt-install-bootstrap-${RUN_ID}"
EXTERNAL_PROJECT="cntxt-install-external-${RUN_ID}"
DETECTION_PROJECT="cntxt-install-detection-${RUN_ID}"
ADMIN_PASSWORD="$(openssl rand -hex 24)"
TEMPLATE="$TMP_DIR/template"
MIGRATION_LOG="$TMP_DIR/migration-failure.log"
BOOTSTRAP_LOG="$TMP_DIR/bootstrap-failure.log"
PROJECT_NAMES=()
PROJECT_DIRS=()
PROJECT_FILES=()
EXTERNAL_NETWORK_CREATED=false
EXTERNAL_DATABASE_STARTED=false
NEW_PROJECT_DIR=""

fail() {
  printf 'Error: %s\n' "$*" >&2
  exit 1
}

register_project() {
  PROJECT_NAMES+=("$1")
  PROJECT_DIRS+=("$2")
  PROJECT_FILES+=("$3")
}

compose_for() {
  local project_name="$1" project_dir="$2" compose_file="$3"
  shift 3
  local args=(--project-name "$project_name" --project-directory "$project_dir" --file "$project_dir/$compose_file")
  if [[ -f "$project_dir/.env" ]]; then
    args+=(--env-file "$project_dir/.env")
  fi
  docker compose "${args[@]}" "$@"
}

cleanup() {
  local exit_status=$? index
  trap - EXIT INT TERM HUP
  for index in "${!PROJECT_NAMES[@]}"; do
    if [[ -f "${PROJECT_DIRS[$index]}/${PROJECT_FILES[$index]}" ]]; then
      POSTGRES_PASSWORD=lifecycle-cleanup \
        DATABASE_URL=postgresql://cntxt:lifecycle-cleanup@db:5432/cntxt \
        compose_for "${PROJECT_NAMES[$index]}" "${PROJECT_DIRS[$index]}" "${PROJECT_FILES[$index]}" \
          down --volumes --remove-orphans >/dev/null 2>&1 || {
        printf 'Could not clean isolated Compose project %s.\n' "${PROJECT_NAMES[$index]}" >&2
        exit_status=1
      }
    fi
  done
  if [[ "$EXTERNAL_DATABASE_STARTED" == true ]]; then
    docker rm --force "$EXTERNAL_DATABASE_CONTAINER" >/dev/null 2>&1 || {
      printf 'Could not remove isolated PostgreSQL container %s.\n' "$EXTERNAL_DATABASE_CONTAINER" >&2
      exit_status=1
    }
  fi
  if [[ "$EXTERNAL_NETWORK_CREATED" == true ]]; then
    docker network rm "$EXTERNAL_NETWORK" >/dev/null 2>&1 || {
      printf 'Could not remove isolated Docker network %s.\n' "$EXTERNAL_NETWORK" >&2
      exit_status=1
    }
  fi
  for image in "$APP_IMAGE" "$POSTGRES_IMAGE"; do
    if docker image inspect "$image" >/dev/null 2>&1; then
      docker image rm --force "$image" >/dev/null || {
        printf 'Could not remove isolated image tag %s.\n' "$image" >&2
        exit_status=1
      }
    fi
  done
  if (( exit_status == 0 )); then
    rm -rf -- "$TMP_DIR"
  else
    printf 'Lifecycle failure artifacts retained at %s.\n' "$TMP_DIR" >&2
  fi
  exit "$exit_status"
}

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

command -v docker >/dev/null 2>&1 || fail "Docker is required for installer lifecycle tests."
docker compose version >/dev/null 2>&1 || fail "Docker Compose v2 is required."
docker info >/dev/null 2>&1 || fail "Docker daemon access is required for installer lifecycle tests."

mkdir -p "$TEMPLATE"
git -C "$REPOSITORY_ROOT" ls-files -z |
  tar --null --exclude='**/.env' --exclude='**/.env.*' --exclude='**/*.pem' --exclude='**/*.key' \
    --exclude='**/*service-account*.json' -T - -cf - |
  tar -xf - -C "$TEMPLATE"

new_project() {
  local project_name="$1" compose_file="$2" project_dir
  project_dir="$TMP_DIR/$project_name"
  mkdir -p "$project_dir"
  cp -a "$TEMPLATE/." "$project_dir/"
  sed -i "s|cntxt-app:local|$APP_IMAGE|g; s|cntxt-postgres:local|$POSTGRES_IMAGE|g" \
    "$project_dir/docker-compose.yml" "$project_dir/docker-compose.external.yml"
  register_project "$project_name" "$project_dir" "$compose_file"
  NEW_PROJECT_DIR="$project_dir"
}

run_installer() {
  local project_name="$1" project_dir="$2" compose_file="$3"
  shift 3
  (
    cd "$project_dir"
    export COMPOSE_PROJECT_NAME="$project_name"
    export CNTXT_COMPOSE_FILE="$compose_file"
    export CNTXT_INSTALL_CONFIRM=yes
    export CNTXT_PUBLIC_URL=https://installer-lifecycle.example.test
    export CNTXT_ADMIN_EMAIL=installer-admin@example.test
    export CNTXT_ADMIN_NAME="Synthetic Installer Administrator"
    export CNTXT_ADMIN_PASSWORD="$ADMIN_PASSWORD"
    export PORT=0
    export WEB_PORT=0
    "$project_dir/install.sh" "$@"
  )
}

assert_equal() {
  [[ "$1" == "$2" ]] || fail "Expected <$2>, got <$1>."
}

internal_scalar() {
  local project_name="$1" project_dir="$2" query="$3"
  compose_for "$project_name" "$project_dir" docker-compose.yml \
    exec -T db psql -XAtq -U cntxt -d cntxt -c "$query"
}

verify_internal_installation() {
  local project_name="$1" project_dir="$2"
  [[ -f "$project_dir/.env" ]] || fail "The installer did not preserve its .env file."
  [[ "$(stat -c '%a' "$project_dir/.env")" == 600 ]] || fail "The generated .env permissions are not 0600."
  [[ "$(grep -c '^POSTGRES_PASSWORD=' "$project_dir/.env")" == 1 ]] || fail "Generated database credentials are missing."
  [[ "$(grep -c '^DATABASE_URL=' "$project_dir/.env")" == 1 ]] || fail "The database URL is missing."
  [[ "$(internal_scalar "$project_name" "$project_dir" 'SELECT count(*) FROM cntxt.admin_users')" == 1 ]] ||
    fail "The recovered installation does not have exactly one administrator."
  [[ "$(internal_scalar "$project_name" "$project_dir" "SELECT count(*) FROM cntxt.\"user\" WHERE email = 'installer-admin@example.test'")" == 1 ]] ||
    fail "The administrator identity was not preserved."
}

new_project "$MIGRATION_PROJECT" docker-compose.yml
migration_dir="$NEW_PROJECT_DIR"
cp "$migration_dir/docker-compose.yml" "$TMP_DIR/migration-compose.yml"
sed -i 's|node apps/api/dist/migrate.js && node apps/api/dist/migrate-auth.js|exit 1|' \
  "$migration_dir/docker-compose.yml"
if run_installer "$MIGRATION_PROJECT" "$migration_dir" docker-compose.yml install >"$MIGRATION_LOG" 2>&1; then
  fail "The expected migration failure was not observed."
fi
if ! grep -q 'retry ./install.sh install' "$MIGRATION_LOG"; then
  sed -n '1,100p' "$MIGRATION_LOG" >&2
  fail "The migration failure did not recommend the working recovery command."
fi
[[ -f "$migration_dir/.env" ]] || fail "Migration failure removed the generated .env."
[[ "$(cat "$migration_dir/.cntxt-installation")" == initializing ]] ||
  fail "Migration failure did not persist the interrupted-installation state."
migration_env_hash="$(sha256sum "$migration_dir/.env")"
database_volume_before="$(docker volume ls --quiet --filter "label=com.docker.compose.project=$MIGRATION_PROJECT" \
  --filter "label=com.docker.compose.volume=cntxt-postgres")"
cp "$TMP_DIR/migration-compose.yml" "$migration_dir/docker-compose.yml"
run_installer "$MIGRATION_PROJECT" "$migration_dir" docker-compose.yml install
verify_internal_installation "$MIGRATION_PROJECT" "$migration_dir"
assert_equal "$(sha256sum "$migration_dir/.env")" "$migration_env_hash"
assert_equal "$(docker volume ls --quiet --filter "label=com.docker.compose.project=$MIGRATION_PROJECT" \
  --filter "label=com.docker.compose.volume=cntxt-postgres")" "$database_volume_before"

new_project "$BOOTSTRAP_PROJECT" docker-compose.yml
bootstrap_dir="$NEW_PROJECT_DIR"
cp "$bootstrap_dir/docker-compose.yml" "$TMP_DIR/bootstrap-compose.yml"
sed -i 's|entrypoint: \["node", "apps/api/dist/bootstrap-admin.js"\]|entrypoint: ["sh", "-c", "exit 1"]|' \
  "$bootstrap_dir/docker-compose.yml"
if run_installer "$BOOTSTRAP_PROJECT" "$bootstrap_dir" docker-compose.yml install >"$BOOTSTRAP_LOG" 2>&1; then
  fail "The expected administrator bootstrap failure was not observed."
fi
grep -q 'retry ./install.sh install' "$BOOTSTRAP_LOG" ||
  fail "The bootstrap failure did not recommend the working recovery command."
[[ "$(cat "$bootstrap_dir/.cntxt-installation")" == initializing ]] ||
  fail "Bootstrap failure did not preserve the interrupted-installation state."
bootstrap_env_hash="$(sha256sum "$bootstrap_dir/.env")"
cp "$TMP_DIR/bootstrap-compose.yml" "$bootstrap_dir/docker-compose.yml"
run_installer "$BOOTSTRAP_PROJECT" "$bootstrap_dir" docker-compose.yml install
verify_internal_installation "$BOOTSTRAP_PROJECT" "$bootstrap_dir"
assert_equal "$(sha256sum "$bootstrap_dir/.env")" "$bootstrap_env_hash"

database_sentinel="synthetic-${RUN_ID}"
internal_scalar "$MIGRATION_PROJECT" "$migration_dir" \
  "CREATE TABLE cntxt.installer_lifecycle_sentinel (value text NOT NULL); INSERT INTO cntxt.installer_lifecycle_sentinel VALUES ('$database_sentinel')" \
  >/dev/null
branding_volume="$(docker volume ls --quiet --filter "label=com.docker.compose.project=$MIGRATION_PROJECT" \
  --filter "label=com.docker.compose.volume=cntxt-branding")"
auth_volume="$(docker volume ls --quiet --filter "label=com.docker.compose.project=$MIGRATION_PROJECT" \
  --filter "label=com.docker.compose.volume=cntxt-auth-secret")"
[[ -n "$branding_volume" && -n "$auth_volume" ]] || fail "Expected persistent branding and auth volumes were not created."
docker run --rm --user 0:0 --volume "$branding_volume:/lifecycle" --entrypoint sh "$APP_IMAGE" \
  -c "printf '%s' '$database_sentinel' > /lifecycle/installer-lifecycle-sentinel"
auth_secret_hash="$(docker run --rm --user 0:0 --volume "$auth_volume:/lifecycle" --entrypoint sh "$APP_IMAGE" \
  -c 'sha256sum /lifecycle/better-auth-secret')"
migration_env_hash="$(sha256sum "$migration_dir/.env")"
migration_volume_set="$(docker volume ls --quiet --filter "label=com.docker.compose.project=$MIGRATION_PROJECT" | sort)"
migration_count="$(internal_scalar "$MIGRATION_PROJECT" "$migration_dir" 'SELECT count(*) FROM cntxt.schema_migrations')"

run_installer "$MIGRATION_PROJECT" "$migration_dir" docker-compose.yml update
run_installer "$MIGRATION_PROJECT" "$migration_dir" docker-compose.yml update
verify_internal_installation "$MIGRATION_PROJECT" "$migration_dir"
assert_equal "$(internal_scalar "$MIGRATION_PROJECT" "$migration_dir" \
  "SELECT value FROM cntxt.installer_lifecycle_sentinel")" "$database_sentinel"
assert_equal "$(sha256sum "$migration_dir/.env")" "$migration_env_hash"
assert_equal "$(docker volume ls --quiet --filter "label=com.docker.compose.project=$MIGRATION_PROJECT" | sort)" \
  "$migration_volume_set"
assert_equal "$(internal_scalar "$MIGRATION_PROJECT" "$migration_dir" 'SELECT count(*) FROM cntxt.schema_migrations')" \
  "$migration_count"
assert_equal "$(docker run --rm --user 0:0 --volume "$branding_volume:/lifecycle" --entrypoint sh "$APP_IMAGE" \
  -c 'cat /lifecycle/installer-lifecycle-sentinel')" "$database_sentinel"
assert_equal "$(docker run --rm --user 0:0 --volume "$auth_volume:/lifecycle" --entrypoint sh "$APP_IMAGE" \
  -c 'sha256sum /lifecycle/better-auth-secret')" "$auth_secret_hash"

run_installer "$MIGRATION_PROJECT" "$migration_dir" docker-compose.yml stop
run_installer "$MIGRATION_PROJECT" "$migration_dir" docker-compose.yml start
[[ "$(docker inspect --format '{{.State.Health.Status}}' "$(compose_for "$MIGRATION_PROJECT" "$migration_dir" \
  docker-compose.yml ps --quiet api)")" == healthy ]] || fail "The API did not recover after stop/start."

docker network create "$EXTERNAL_NETWORK" >/dev/null
EXTERNAL_NETWORK_CREATED=true
docker run --detach --rm --name "$EXTERNAL_DATABASE_CONTAINER" --network "$EXTERNAL_NETWORK" \
  --network-alias cntxt-external-db \
  --env POSTGRES_USER=cntxt --env POSTGRES_PASSWORD="$EXTERNAL_DATABASE_PASSWORD" --env POSTGRES_DB=postgres \
  --env PGDATA=/var/lib/postgresql/19/docker \
  --health-cmd "pg_isready -h 127.0.0.1 -U cntxt -d postgres" \
  --health-interval 2s --health-timeout 3s --health-retries 30 postgres:19.0-alpine3.24 >/dev/null
EXTERNAL_DATABASE_STARTED=true
database_ready=false
for _ in $(seq 1 90); do
  if [[ "$(docker inspect --format '{{.State.Health.Status}}' "$EXTERNAL_DATABASE_CONTAINER")" == healthy ]]; then
    database_ready=true
    break
  fi
  sleep 1
done
[[ "$database_ready" == true ]] || fail "The isolated external PostgreSQL server did not become healthy."
docker exec "$EXTERNAL_DATABASE_CONTAINER" createdb --username cntxt cntxt_existing
docker exec "$EXTERNAL_DATABASE_CONTAINER" createdb --username cntxt cntxt_fresh
docker exec "$EXTERNAL_DATABASE_CONTAINER" psql --username cntxt --dbname cntxt_existing \
  --command 'CREATE TABLE public.preexisting_data (value text); INSERT INTO public.preexisting_data VALUES ('"'"'preserve-me'"'"')' \
  >/dev/null

new_project "$DETECTION_PROJECT" docker-compose.external.yml
detection_dir="$NEW_PROJECT_DIR"
cat >>"$detection_dir/docker-compose.external.yml" <<EOF

networks:
  default:
    external: true
    name: $EXTERNAL_NETWORK
EOF
if (
  cd "$detection_dir"
  export COMPOSE_PROJECT_NAME="$DETECTION_PROJECT"
  export CNTXT_COMPOSE_FILE=docker-compose.external.yml
  export CNTXT_DATABASE_URL="postgresql://cntxt:${EXTERNAL_DATABASE_PASSWORD}@cntxt-external-db:5432/cntxt_existing"
  ./install.sh install
) >"$TMP_DIR/existing-database.log" 2>&1; then
  fail "The installer accepted a non-empty external database as fresh."
fi
[[ ! -e "$detection_dir/.env" ]] || fail "The existing-database guard wrote a new .env."
assert_equal "$(docker exec "$EXTERNAL_DATABASE_CONTAINER" psql -XAtq -U cntxt -d cntxt_existing \
  -c 'SELECT value FROM public.preexisting_data')" preserve-me

new_project "$EXTERNAL_PROJECT" docker-compose.external.yml
external_dir="$NEW_PROJECT_DIR"
cat >>"$external_dir/docker-compose.external.yml" <<EOF

networks:
  default:
    external: true
    name: $EXTERNAL_NETWORK
EOF
(
  cd "$external_dir"
  export COMPOSE_PROJECT_NAME="$EXTERNAL_PROJECT"
  export CNTXT_COMPOSE_FILE=docker-compose.external.yml
  export CNTXT_INSTALL_CONFIRM=yes
  export CNTXT_PUBLIC_URL=https://installer-lifecycle.example.test
  export CNTXT_ADMIN_EMAIL=external-admin@example.test
  export CNTXT_ADMIN_NAME="Synthetic External Administrator"
  export CNTXT_ADMIN_PASSWORD="$ADMIN_PASSWORD"
  export PORT=0
  export WEB_PORT=0
  export CNTXT_DATABASE_URL="postgresql://cntxt:${EXTERNAL_DATABASE_PASSWORD}@cntxt-external-db:5432/cntxt_fresh"
  ./install.sh install
)
[[ "$(docker exec "$EXTERNAL_DATABASE_CONTAINER" psql -XAtq -U cntxt -d cntxt_fresh \
  -c 'SELECT count(*) FROM cntxt.admin_users')" == 1 ]] ||
  fail "The external PostgreSQL installation did not complete administrator bootstrap."
[[ -f "$external_dir/.env" ]] || fail "External installation configuration was not persisted."
grep -q "^DATABASE_URL='postgresql://cntxt:" "$external_dir/.env" ||
  fail "The external database URL was not preserved in the installer configuration."
grep -q '^CNTXT_COMPOSE_FILE=docker-compose.external.yml$' "$external_dir/.env" ||
  fail "The external Compose mode was not persisted."
if grep -q '^POSTGRES_PASSWORD=' "$external_dir/.env"; then
  fail "External PostgreSQL installation unexpectedly generated internal database credentials."
fi
(
  cd "$external_dir"
  export COMPOSE_PROJECT_NAME="$EXTERNAL_PROJECT"
  unset CNTXT_COMPOSE_FILE CNTXT_DATABASE_URL
  ./install.sh status
  ./install.sh restart
) >"$TMP_DIR/external-subsequent-commands.log" 2>&1 ||
  fail "External status/restart commands did not recover their saved Compose mode."

printf 'Isolated installer lifecycle tests passed (fresh, migration/bootstrap recovery, upgrades, persistence, start/stop, and external PostgreSQL).\n'
