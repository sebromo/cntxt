#!/usr/bin/env bash
set -euo pipefail

root_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root_dir"
source "$root_dir/scripts/docker-test-stack-guards.sh"

action="${1:-}"
if [[ "$action" != "up" && "$action" != "down" && "$action" != "reset" ]]; then
  printf 'Usage: bash scripts/docker-test-stack.sh {up|down|reset}\n' >&2
  exit 2
fi

docker_command=(docker)
if ! docker info >/dev/null 2>&1; then
  if sudo -n docker info >/dev/null 2>&1; then
    docker_command=(sudo -n docker)
  else
    printf 'No non-interactive Docker daemon access. Configure rootless Docker, docker-group access, or authorized sudo -n once; tests will not prompt the user.\n' >&2
    exit 1
  fi
fi

compose=("${docker_command[@]}" compose --file "$root_dir/docker-compose.yml" \
  --env-file "$root_dir/.env.docker-test" --project-name cntxt-csv-test)

check_no_active_import() {
  local database_container loads_table load_state lock_busy active_transaction parsing_count recent_parsing reason
  database_container="$("${compose[@]}" ps --status running --services db)"
  if [[ -z "$database_container" ]]; then
    return
  fi

  loads_table="$("${compose[@]}" exec -T db sh -ec '
    psql -U "$POSTGRES_USER" -d "$CNTXT_DB_NAME" -tA -c "SELECT to_regclass(\$\$cntxt.academic_loads\$\$) IS NOT NULL"
  ' | tr -d '[:space:]')"
  if [[ "$loads_table" != "t" ]]; then
    return
  fi

  load_state="$("${compose[@]}" exec -T db sh -ec '
    psql -U "$POSTGRES_USER" -d "$CNTXT_DB_NAME" -tA -F "|" -c "WITH lock_probe AS (
      SELECT pg_try_advisory_lock(hashtext(\$\$cntxt-academic-import-operation\$\$)) AS acquired
    ), parsing AS (
      SELECT count(*) AS total,
        count(*) FILTER (WHERE uploaded_at > now() - interval \$\$60 seconds\$\$) AS recent
      FROM cntxt.academic_loads
      WHERE status = \$\$parsing\$\$
    ), active_transaction AS (
      SELECT EXISTS (
        SELECT 1
        FROM pg_stat_activity activity
        WHERE activity.application_name = \$\$cntxt-api\$\$
          AND activity.datname = current_database()
          AND activity.xact_start IS NOT NULL
          AND activity.state IN (\$\$active\$\$, \$\$idle in transaction\$\$)
          AND (
            activity.query ILIKE \$\$%academic_load_%\$\$
            OR activity.query ILIKE \$\$%academic_import_%\$\$
          )
      ) AS present
    )
    SELECT (NOT lock_probe.acquired)::text, active_transaction.present::text,
      parsing.total::text, parsing.recent::text
    FROM lock_probe CROSS JOIN active_transaction CROSS JOIN parsing"
  ' | tr -d '[:space:]')"
  IFS='|' read -r lock_busy active_transaction parsing_count recent_parsing <<< "$load_state"
  if ! reason="$(active_import_reason "$lock_busy" "$active_transaction")"; then
    printf 'Could not determine whether an import is active.\n' >&2
    return 1
  fi
  if [[ -z "$reason" ]]; then
    return 0
  fi
  printf 'Refusing to recreate the test stack: active import detected by %s (parsing=%s, recent_parsing=%s).\n' \
    "$reason" "${parsing_count:-unknown}" "${recent_parsing:-unknown}" >&2
  return 1
}

quiesce_stack() {
  local web_container api_container
  web_container="$("${compose[@]}" ps --status running --services web)"
  api_container="$("${compose[@]}" ps --status running --services api)"

  if [[ -n "$web_container" ]]; then
    "${compose[@]}" stop --timeout 30 web
  fi
  if ! check_no_active_import; then
    if [[ -n "$web_container" ]]; then
      "${compose[@]}" start web
    fi
    return 1
  fi
  if [[ -n "$api_container" ]]; then
    "${compose[@]}" stop --timeout 60 api
  fi
}

mark_interrupted_imports() {
  "${compose[@]}" exec -T db sh -ec '
    psql -U "$POSTGRES_USER" -d "$CNTXT_DB_NAME" -v ON_ERROR_STOP=1 -c "WITH interrupted AS (
      UPDATE cntxt.academic_loads
      SET status = \$\$failed\$\$,
        rejected_rows = greatest(rejected_rows, 1),
        progress_phase = \$\$failed\$\$,
        failure_reason = \$\$Test environment stopped before import processing completed.\$\$,
        summary = jsonb_build_object(\$\$errors\$\$, jsonb_build_array(jsonb_build_object(\$\$message\$\$, \$\$Test environment stopped before import processing completed.\$\$)))
      WHERE status = \$\$parsing\$\$
      RETURNING load_id AS import_id
    )
    UPDATE cntxt.academic_import_progress progress
    SET phase = \$\$failed\$\$, updated_at = now()
    FROM interrupted
    WHERE progress.import_id = interrupted.import_id"
  ' >/dev/null
}

ensure_test_admin() {
  local has_admin
  has_admin="$("${compose[@]}" exec -T db sh -ec '
    psql -U "$POSTGRES_USER" -d "$CNTXT_DB_NAME" -tA -c "SELECT EXISTS (SELECT 1 FROM cntxt.admin_users)"
  ' | tr -d '[:space:]')"
  if [[ "$has_admin" != "t" ]]; then
    "${compose[@]}" --profile admin-bootstrap run --no-deps --rm admin-bootstrap \
      test-admin@example.test "CNTXT Docker Test Admin"
  fi
}

verify_database_initialization() {
  "${compose[@]}" exec -T db sh -ec '
    case "$CNTXT_APP_USER:$CNTXT_MIGRATOR_USER" in
      (*[!a-zA-Z0-9_:]*) echo "Database role names must contain only letters, digits, and underscores." >&2; exit 1 ;;
    esac

    psql -U "$POSTGRES_USER" -d "$CNTXT_DB_NAME" -v ON_ERROR_STOP=1 -c "
      DO \$verify\$
      BEGIN
        IF (SELECT count(*) FROM pg_roles WHERE rolname IN (\$\$${CNTXT_APP_USER}\$\$, \$\$${CNTXT_MIGRATOR_USER}\$\$)
            AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole
            AND NOT rolreplication AND NOT rolbypassrls AND NOT rolinherit) <> 2
          OR EXISTS (
            SELECT 1 FROM pg_auth_members membership
            JOIN pg_roles member_role ON member_role.oid = membership.member
            WHERE member_role.rolname IN (\$\$${CNTXT_APP_USER}\$\$, \$\$${CNTXT_MIGRATOR_USER}\$\$)
          ) THEN
          RAISE EXCEPTION \$\$CNTXT application/migrator roles are missing or overprivileged\$\$;
        END IF;
        IF NOT has_database_privilege(\$\$${CNTXT_APP_USER}\$\$, current_database(), \$\$CONNECT\$\$)
          OR has_database_privilege(\$\$${CNTXT_APP_USER}\$\$, current_database(), \$\$TEMPORARY\$\$)
          OR has_database_privilege(\$\$${CNTXT_APP_USER}\$\$, current_database(), \$\$CREATE\$\$) THEN
          RAISE EXCEPTION \$\$CNTXT application database privileges are incorrect\$\$;
        END IF;
        IF pg_get_userbyid((SELECT datdba FROM pg_database WHERE datname = current_database())) <> \$\$${CNTXT_MIGRATOR_USER}\$\$
          OR NOT has_schema_privilege(\$\$${CNTXT_APP_USER}\$\$, \$\$cntxt\$\$, \$\$USAGE\$\$)
          OR has_schema_privilege(\$\$${CNTXT_APP_USER}\$\$, \$\$cntxt\$\$, \$\$CREATE\$\$) THEN
          RAISE EXCEPTION \$\$CNTXT schema/database ownership or privileges are incorrect\$\$;
        END IF;
        IF (SELECT count(*) FROM cntxt.schema_migrations) <> 15
          OR (SELECT max(version) FROM cntxt.schema_migrations) <> 15 THEN
          RAISE EXCEPTION \$\$CNTXT migrations are incomplete\$\$;
        END IF;
        IF to_regclass(\$\$cntxt.academic_loads\$\$) IS NULL
          OR to_regclass(\$\$cntxt.academic_load_students\$\$) IS NULL
          OR to_regclass(\$\$cntxt.academic_load_issues\$\$) IS NULL THEN
          RAISE EXCEPTION \$\$CNTXT academic load schema is missing\$\$;
        END IF;
        IF to_regclass(\$\$cntxt.course_aliases\$\$) IS NULL
          OR to_regclass(\$\$cntxt.academic_load_course_aliases\$\$) IS NULL THEN
          RAISE EXCEPTION \$\$CNTXT course alias schema is missing\$\$;
        END IF;
        IF to_regclass(\$\$cntxt.academic_imports\$\$) IS NULL
          OR to_regclass(\$\$cntxt.academic_import_rows\$\$) IS NULL THEN
          RAISE EXCEPTION \$\$CNTXT academic import schema is missing\$\$;
        END IF;
        IF to_regclass(\$\$cntxt.site_role_permissions\$\$) IS NULL
          OR to_regclass(\$\$cntxt.student_auth_links\$\$) IS NULL
          OR to_regclass(\$\$cntxt.team_submissions\$\$) IS NULL
          OR to_regclass(\$\$cntxt.team_evaluations\$\$) IS NULL THEN
          RAISE EXCEPTION \$\$CNTXT roles and team evaluation schema is missing\$\$;
        END IF;
        IF NOT has_table_privilege(\$\$${CNTXT_APP_USER}\$\$, \$\$cntxt.periods\$\$, \$\$SELECT\$\$)
          OR NOT has_table_privilege(\$\$${CNTXT_APP_USER}\$\$, \$\$cntxt.periods\$\$, \$\$INSERT\$\$)
          OR NOT has_table_privilege(\$\$${CNTXT_APP_USER}\$\$, \$\$cntxt.periods\$\$, \$\$UPDATE\$\$)
          OR NOT has_table_privilege(\$\$${CNTXT_APP_USER}\$\$, \$\$cntxt.periods\$\$, \$\$DELETE\$\$) THEN
          RAISE EXCEPTION \$\$CNTXT runtime table DML privileges are incomplete\$\$;
        END IF;
      END
      \$verify\$;"

    runtime_user="$(PGPASSWORD="$CNTXT_APP_PASSWORD" psql -h 127.0.0.1 -U "$CNTXT_APP_USER" -d "$CNTXT_DB_NAME" -v ON_ERROR_STOP=1 -tA -c "SELECT current_user")"
    if [[ "$runtime_user" != "$CNTXT_APP_USER" ]]; then
      echo "Runtime smoke test connected as an unexpected database role." >&2
      exit 1
    fi

    PGPASSWORD="$CNTXT_APP_PASSWORD" psql -h 127.0.0.1 -U "$CNTXT_APP_USER" -d "$CNTXT_DB_NAME" -v ON_ERROR_STOP=1 -c "
      BEGIN;
      WITH probe AS (
        INSERT INTO cntxt.periods (period_id)
        VALUES (\$\$CNTXT-PERMISSION-PROBE-\$\$ || txid_current())
        RETURNING period_id
      )
      UPDATE cntxt.periods AS period
      SET active = false
      FROM probe
      WHERE period.period_id = probe.period_id;
      DELETE FROM cntxt.periods
      WHERE period_id = \$\$CNTXT-PERMISSION-PROBE-\$\$ || txid_current();
      SELECT count(*) FROM cntxt.academic_loads;
      ROLLBACK;"
    echo "Runtime database permissions verified."
  '
}

prepare_database_roles() {
  "${compose[@]}" exec -T db sh -ec '
    psql -U "$POSTGRES_USER" -d "$CNTXT_DB_NAME" -v ON_ERROR_STOP=1 -f /opt/cntxt/prepare-existing.sql >/dev/null
  '
}

start_stack() {
  "${compose[@]}" config --quiet
  "${compose[@]}" build
  "${compose[@]}" up --detach --force-recreate --wait db
  prepare_database_roles
  "${compose[@]}" up --detach --force-recreate --wait api
  verify_database_initialization
  mark_interrupted_imports
  ensure_test_admin
  "${compose[@]}" up --detach --force-recreate --wait web
  printf 'Disposable CSV test is ready at http://localhost:18081\n'
}

case "$action" in
  up)
    quiesce_stack
    "${compose[@]}" down --timeout 60 --remove-orphans
    start_stack
    ;;
  down)
    quiesce_stack
    "${compose[@]}" down --timeout 60 --remove-orphans
    ;;
  reset)
    quiesce_stack
    "${compose[@]}" down --timeout 60 --volumes --remove-orphans
    start_stack
    ;;
esac