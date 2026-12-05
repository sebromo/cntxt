normalize_postgres_boolean() {
  case "$1" in
    t|true) printf 'true\n' ;;
    f|false) printf 'false\n' ;;
    *)
      printf 'Unexpected PostgreSQL boolean value: %s\n' "$1" >&2
      return 2
      ;;
  esac
}

active_import_reason() {
  local lock_busy active_transaction
  lock_busy="$(normalize_postgres_boolean "$1")" || return $?
  active_transaction="$(normalize_postgres_boolean "$2")" || return $?

  if [[ "$lock_busy" == "true" ]]; then
    printf 'advisory_lock\n'
  elif [[ "$active_transaction" == "true" ]]; then
    printf 'active_import_transaction\n'
  fi
}
