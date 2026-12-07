#!/usr/bin/env bash
set -euo pipefail

: "${CNTXT_IMPORT_TEST_DATABASE_URL:?Set a dedicated test database URL}"

node_options="${NODE_OPTIONS:-}"
case " $node_options " in
  *" --throw-deprecation "*) ;;
  *) node_options="${node_options:+$node_options }--throw-deprecation" ;;
esac

DATABASE_POOL_MAX=1 \
NODE_OPTIONS="$node_options" \
  npm run test --workspace @cntxt/backend -- tests/academic-loads.test.ts
