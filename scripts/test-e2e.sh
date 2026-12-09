#!/usr/bin/env bash
set -euo pipefail

root_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root_dir"
source "$root_dir/scripts/e2e-quiescence.sh"
CNTXT_E2E_ROOT="$root_dir"

node_major="$(node -p 'process.versions.node.split(".")[0]')"
if (( node_major != 26 )); then
  printf 'CNTXT local browser tests require Node.js 26.x; found %s.\n' "$(node --version)" >&2
  exit 1
fi

case " ${NODE_OPTIONS:-} " in
  *" --throw-deprecation "*) ;;
  *) export NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--throw-deprecation" ;;
esac

docker_sudo=false
if command docker info >/dev/null 2>&1; then
  :
elif command sudo -n docker info >/dev/null 2>&1; then
  docker_sudo=true
else
  printf 'Docker daemon access is required. Configure direct Docker access or authorized sudo -n; this script will not prompt.\n' >&2
  exit 1
fi

docker() {
  if [[ "$docker_sudo" == true ]]; then
    command sudo -n docker "$@"
  else
    command docker "$@"
  fi
}

api_port="${CNTXT_E2E_API_PORT:-3000}"
web_port="${CNTXT_E2E_WEB_PORT:-5173}"
api_origin="http://localhost:$api_port"
web_origin="http://localhost:$web_port"

random_hex() {
  node --input-type=commonjs -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("hex"))'
}

node - "$api_port" "$web_port" <<'NODE'
const net = require("node:net");
const ports = process.argv.slice(2).map(Number);
if (ports.some((port) => !Number.isInteger(port) || port < 1 || port > 65535)) {
  console.error("CNTXT_E2E_API_PORT and CNTXT_E2E_WEB_PORT must be valid TCP ports.");
  process.exit(1);
}
let pending = ports.length;
let hasError = false;

for (const port of ports) {
  const server = net.createServer();
  server.once("error", (error) => {
    console.error(`Cannot use local test port ${port}: ${error.message}`);
    hasError = true;
    finish();
  });
  server.listen(port, "127.0.0.1", () => server.close(finish));
}

function finish() {
  pending -= 1;
  if (pending === 0 && hasError) process.exitCode = 1;
}
NODE

run_id="$(random_hex)"
container_name="cntxt-e2e-postgres-${run_id:0:16}"
postgres_image="cntxt-postgres:e2e-${run_id:0:16}"
postgres_password="$(random_hex)"
auth_secret="$(random_hex)"
admin_password="$(random_hex)"
api_log="$(mktemp)"
web_log="$(mktemp)"
shutdown_lock_log="$(mktemp)"
playwright_results="$(mktemp -d "${TMPDIR:-/tmp}/cntxt-playwright-results.XXXXXX")"
image_built=false
api_pid=""
web_pid=""
e2e_database_url=""

cleanup() {
  local exit_status=$?
  trap - EXIT INT TERM HUP

  if [[ -n "$web_pid" ]] && kill -0 "$web_pid" 2>/dev/null; then
    if ! kill "$web_pid"; then
      printf 'Could not stop the local test web ingress.\n' >&2
      exit_status=1
    fi
    wait "$web_pid" 2>/dev/null || true
    web_pid=""
  fi

  if [[ -n "$api_pid" ]] && kill -0 "$api_pid" 2>/dev/null && [[ -n "$e2e_database_url" ]]; then
    if ! cntxt_e2e_quiesce_api "$e2e_database_url" "$api_pid" "$shutdown_lock_log" "$web_log"; then
      web_pid="${CNTXT_E2E_WEB_PID:-}"
      printf 'Local test services and isolated container %s were preserved (API PID %s).\n' \
        "$container_name" "$api_pid" >&2
      exit 1
    fi
    api_pid=""
  fi

  if [[ -n "$api_pid" ]] && kill -0 "$api_pid" 2>/dev/null; then
    if ! kill "$api_pid"; then
      printf 'Could not stop the local test API.\n' >&2
      exit_status=1
    fi
    wait "$api_pid" 2>/dev/null || true
    api_pid=""
  fi

  if container_id="$(docker container ls -aq --filter "name=^/${container_name}$")"; then
    if [[ -n "$container_id" ]] && ! docker container rm --force --volumes "$container_id" >/dev/null; then
      printf 'Could not remove the isolated PostgreSQL test container and its temporary data.\n' >&2
      exit_status=1
    fi
  else
    printf 'Could not verify cleanup of the isolated PostgreSQL test container.\n' >&2
    exit_status=1
  fi

  if [[ "$image_built" == true ]] && ! docker image rm --force "$postgres_image" >/dev/null; then
    printf 'Could not remove the temporary PostgreSQL test image tag.\n' >&2
    exit_status=1
  fi
  rm -f -- "$api_log" "$web_log" "$shutdown_lock_log"
  rm -rf -- "$playwright_results"
  exit "$exit_status"
}

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

docker build --file Dockerfile.postgres --tag "$postgres_image" .
image_built=true

(
  export POSTGRES_PASSWORD="$postgres_password"
  docker run --detach --rm \
    --name "$container_name" \
    --publish 127.0.0.1::5432 \
    --env POSTGRES_DB=cntxt \
    --env POSTGRES_USER=cntxt \
    --env POSTGRES_PASSWORD \
    --env POSTGRES_INITDB_ARGS=--encoding=UTF8 \
    --env PGDATA=/var/lib/postgresql/19/docker \
    --health-cmd "pg_isready -h 127.0.0.1 -U cntxt -d cntxt" \
    --health-interval 2s \
    --health-timeout 3s \
    --health-retries 30 \
    "$postgres_image" >/dev/null
)

database_ready=false
for attempt in $(seq 1 90); do
  health_status="$(docker inspect --format '{{.State.Health.Status}}' "$container_name")"
  if [[ "$health_status" == "healthy" ]]; then
    database_ready=true
    break
  fi
  if [[ "$health_status" == "unhealthy" ]]; then
    docker logs "$container_name" >&2
    break
  fi
  sleep 1
done
if [[ "$database_ready" != true ]]; then
  printf 'The temporary PostgreSQL 19 test server did not become healthy.\n' >&2
  exit 1
fi

server_major="$(docker exec "$container_name" psql --username cntxt --dbname cntxt --tuples-only --no-align \
  --command "SELECT setting::integer / 10000 FROM pg_settings WHERE name = 'server_version_num'")"
if [[ "$server_major" != "19" ]]; then
  printf 'The local browser test database must use PostgreSQL 19; found major version %s.\n' "$server_major" >&2
  exit 1
fi

database_port_mapping="$(docker port "$container_name" 5432/tcp | head -n 1)"
database_port="${database_port_mapping##*:}"
if [[ ! "$database_port" =~ ^[0-9]+$ ]]; then
  printf 'Could not determine the temporary PostgreSQL port.\n' >&2
  exit 1
fi

for database_name in cntxt_import_test cntxt_auth_test cntxt_csv_e2e_test; do
  docker exec "$container_name" createdb --username cntxt --owner cntxt "$database_name"
  docker exec "$container_name" psql --username cntxt --dbname "$database_name" \
    --set ON_ERROR_STOP=1 --command 'CREATE SCHEMA cntxt AUTHORIZATION cntxt' >/dev/null
done

base_database_url="postgresql://cntxt:${postgres_password}@127.0.0.1:${database_port}/cntxt"
import_database_url="postgresql://cntxt:${postgres_password}@127.0.0.1:${database_port}/cntxt_import_test"
auth_database_url="postgresql://cntxt:${postgres_password}@127.0.0.1:${database_port}/cntxt_auth_test"
e2e_database_url="postgresql://cntxt:${postgres_password}@127.0.0.1:${database_port}/cntxt_csv_e2e_test"
test_origin="$web_origin"

printf 'Running the academic-import PostgreSQL integration suite on an isolated database.\n'
env -u AUTH_TEST_DATABASE_URL -u CNTXT_IMPORT_TEST_DATABASE_URL \
  DATABASE_URL="$import_database_url" \
  npm run db:migrate-auth -w @cntxt/api
env -u AUTH_TEST_DATABASE_URL -u CNTXT_IMPORT_TEST_DATABASE_URL \
  DATABASE_URL="$import_database_url" \
  npm run db:migrate -w @cntxt/api
env -u AUTH_TEST_DATABASE_URL \
  -u CNTXT_IMPORT_TEST_DATABASE_URL \
  DATABASE_URL="$base_database_url" \
  CNTXT_IMPORT_TEST_DATABASE_URL="$import_database_url" \
  npm run test:integration

printf 'Preparing and testing isolated authentication/authorization fixtures.\n'
env -u CNTXT_IMPORT_TEST_DATABASE_URL \
  AUTH_TEST_DATABASE_URL="$auth_database_url" \
  DATABASE_URL="$base_database_url" \
  BETTER_AUTH_SECRET="$auth_secret" \
  BETTER_AUTH_URL="$api_origin" \
  ALLOWED_ORIGIN="$test_origin" \
  GOOGLE_ALLOWED_DOMAINS=example.test \
  npm run db:setup-test -w @cntxt/api

for test_file in \
  tests/app.test.ts \
  tests/academic-admin-postgres.test.ts \
  tests/access-control-postgres.test.ts \
  tests/postgres-settings.test.ts; do
  env -u CNTXT_IMPORT_TEST_DATABASE_URL \
    AUTH_TEST_DATABASE_URL="$auth_database_url" \
    DATABASE_URL="$base_database_url" \
    BETTER_AUTH_SECRET="$auth_secret" \
    ALLOWED_ORIGIN="$test_origin" \
    GOOGLE_ALLOWED_DOMAINS=example.test \
    npm run test -w @cntxt/api -- "$test_file"
done

printf 'Preparing synthetic browser fixtures in a fresh PostgreSQL 19 database.\n'
env -u CNTXT_IMPORT_TEST_DATABASE_URL \
  AUTH_TEST_DATABASE_URL="$e2e_database_url" \
  DATABASE_URL="$base_database_url" \
  BETTER_AUTH_SECRET="$auth_secret" \
  ALLOWED_ORIGIN="$test_origin" \
  GOOGLE_ALLOWED_DOMAINS=example.test \
  CNTXT_TEST_STUDENT_EMAIL=estudiante.alpha@example.test \
  npm run db:setup-test -w @cntxt/api

env -u AUTH_TEST_DATABASE_URL -u CNTXT_IMPORT_TEST_DATABASE_URL \
  DATABASE_URL="$e2e_database_url" \
  BETTER_AUTH_SECRET="$auth_secret" \
  AUTH_BOOTSTRAP_PASSWORD="$admin_password" \
  BETTER_AUTH_URL="$api_origin" \
  ALLOWED_ORIGIN="$test_origin" \
  GOOGLE_ALLOWED_DOMAINS=example.test \
  npm run admin:bootstrap -w @cntxt/api -- test-admin@example.test "CNTXT E2E Administrator"

(
  export PGPASSWORD="$postgres_password"
  docker exec -i --env PGPASSWORD "$container_name" \
    psql --host 127.0.0.1 --username cntxt --dbname cntxt_csv_e2e_test --set ON_ERROR_STOP=1 <<'SQL'
INSERT INTO cntxt.project_teams (project_id, team_number, team_title, project_type)
SELECT project_id, 1, 'CNTXT E2E Team', 'PA'
FROM cntxt.classroom_projects
WHERE teacher_id = 'CNTXT-TEST-TEACHER-A' AND course_code = 'CNTXT101'
ON CONFLICT (project_id, team_number) DO UPDATE SET team_title = EXCLUDED.team_title;
SQL
)

npx playwright install chromium
npm run build -w @cntxt/api

env -u AUTH_TEST_DATABASE_URL -u CNTXT_IMPORT_TEST_DATABASE_URL \
  DATABASE_URL="$e2e_database_url" \
  BETTER_AUTH_SECRET="$auth_secret" \
  BETTER_AUTH_URL="$api_origin" \
  AUTH_MODE=password \
  ALLOWED_ORIGIN="$test_origin" \
  GOOGLE_ALLOWED_DOMAINS=example.test \
  PERIODO_MATRICULAS=CNTXT-TEST-2026 \
  PERIODO_OPERATIVO=CNTXT-TEST-2026 \
  DATABASE_POOL_MAX=1 \
  HOST=127.0.0.1 \
  PORT="$api_port" \
  LOG_LEVEL=error \
  node apps/api/dist/server.js >"$api_log" 2>&1 &
api_pid=$!

(
  cd apps/web
  exec env \
    -u DATABASE_URL \
    -u AUTH_TEST_DATABASE_URL \
    -u CNTXT_IMPORT_TEST_DATABASE_URL \
    -u BETTER_AUTH_SECRET \
    -u AUTH_BOOTSTRAP_PASSWORD \
    VITE_API_BASE_URL="" \
    CNTXT_API_PROXY_TARGET="$api_origin" \
    ../../node_modules/.bin/vite --host 127.0.0.1 --port "$web_port" --strictPort
) >"$web_log" 2>&1 &
web_pid=$!

api_ready=false
web_ready=false
for attempt in $(seq 1 60); do
  if [[ "$api_ready" != true ]] && kill -0 "$api_pid" 2>/dev/null \
    && curl --silent --fail "http://127.0.0.1:$api_port/health" >/dev/null; then
    api_ready=true
  fi
  if [[ "$web_ready" != true ]] && kill -0 "$web_pid" 2>/dev/null \
    && curl --silent --fail "http://127.0.0.1:$web_port/" >/dev/null; then
    web_ready=true
  fi
  if [[ "$api_ready" == true && "$web_ready" == true ]]; then
    break
  fi
  sleep 1
done

if [[ "$api_ready" != true || "$web_ready" != true ]]; then
  printf 'The local API or Vite server did not become ready.\n' >&2
  tail -n 60 "$api_log" "$web_log" >&2
  exit 1
fi

printf 'Running Playwright against the isolated local API and web app.\n'
env -u DATABASE_URL \
  -u AUTH_TEST_DATABASE_URL \
  -u CNTXT_IMPORT_TEST_DATABASE_URL \
  -u BETTER_AUTH_SECRET \
  -u AUTH_BOOTSTRAP_PASSWORD \
  CNTXT_TEST_WEB_URL="$web_origin" \
  CNTXT_TEST_TEACHER_EMAIL=docente.alpha@example.test \
  CNTXT_TEST_TEACHER_PASSWORD=cntxt-local-2026 \
  CNTXT_TEST_STUDENT_EMAIL=estudiante.alpha@example.test \
  CNTXT_TEST_STUDENT_PASSWORD=cntxt-local-2026 \
  CNTXT_TEST_ADMIN_EMAIL=test-admin@example.test \
  CNTXT_TEST_ADMIN_PASSWORD="$admin_password" \
  CNTXT_PLAYWRIGHT_OUTPUT_DIR="$playwright_results" \
  npm run test:e2e -w @cntxt/web -- "$@"
