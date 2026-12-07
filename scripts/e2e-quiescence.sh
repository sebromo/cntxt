cntxt_e2e_start_web_ingress() {
  local web_log="$1"
  (
    cd "$CNTXT_E2E_ROOT/apps/web"
    exec env \
      -u DATABASE_URL \
      -u AUTH_TEST_DATABASE_URL \
      -u CNTXT_IMPORT_TEST_DATABASE_URL \
      -u BETTER_AUTH_SECRET \
      -u AUTH_BOOTSTRAP_PASSWORD \
      VITE_API_BASE_URL="" \
      ../../node_modules/.bin/vite --host 127.0.0.1 --strictPort
  ) >"$web_log" 2>&1 &
  CNTXT_E2E_WEB_PID=$!
}

cntxt_e2e_quiesce_api() {
  local database_url="$1"
  local api_pid="$2"
  local lock_log="$3"
  local web_log="$4"
  local lock_acquired=false
  local exit_status=0

  if [[ -z "$api_pid" ]] || ! kill -0 "$api_pid" 2>/dev/null; then
    return 0
  fi

  : >"$lock_log"
  node "$CNTXT_E2E_ROOT/scripts/hold-import-shutdown-lock.mjs" "$database_url" >"$lock_log" 2>&1 &
  CNTXT_E2E_SHUTDOWN_LOCK_PID=$!
  while kill -0 "$CNTXT_E2E_SHUTDOWN_LOCK_PID" 2>/dev/null; do
    if grep -qx "LOCKED" "$lock_log"; then
      lock_acquired=true
      break
    fi
    sleep 0.1
  done

  if [[ "$lock_acquired" != true ]]; then
    if [[ -n "${CNTXT_E2E_SHUTDOWN_LOCK_PID:-}" ]] && kill -0 "$CNTXT_E2E_SHUTDOWN_LOCK_PID" 2>/dev/null; then
      kill "$CNTXT_E2E_SHUTDOWN_LOCK_PID" 2>/dev/null || true
      wait "$CNTXT_E2E_SHUTDOWN_LOCK_PID" 2>/dev/null || true
    fi
    CNTXT_E2E_SHUTDOWN_LOCK_PID=""
    cntxt_e2e_start_web_ingress "$web_log"
    printf 'Could not acquire the academic-import shutdown lease; the API was left running.\n' >&2
    return 1
  fi

  if ! kill "$api_pid"; then
    printf 'Could not stop the local test API.\n' >&2
    exit_status=1
  else
    wait "$api_pid" 2>/dev/null || true
  fi

  if [[ -n "${CNTXT_E2E_SHUTDOWN_LOCK_PID:-}" ]]; then
    if kill -0 "$CNTXT_E2E_SHUTDOWN_LOCK_PID" 2>/dev/null; then
      if ! kill "$CNTXT_E2E_SHUTDOWN_LOCK_PID"; then
        printf 'Could not release the academic-import shutdown lease.\n' >&2
        exit_status=1
      fi
    fi
    wait "$CNTXT_E2E_SHUTDOWN_LOCK_PID" 2>/dev/null || true
    CNTXT_E2E_SHUTDOWN_LOCK_PID=""
  fi

  if [[ "$exit_status" != 0 ]]; then
    cntxt_e2e_start_web_ingress "$web_log"
    return "$exit_status"
  fi
}
