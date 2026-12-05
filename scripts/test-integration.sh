#!/usr/bin/env bash
set -euo pipefail

: "${CNTXT_IMPORT_TEST_DATABASE_URL:?Set a dedicated test database URL}"
: "${CNTXT_IMPORT_TEST_MIGRATION_DATABASE_URL:?Set its separate migration-role URL}"

npm run test --workspace @cntxt/backend -- tests/academic-loads.test.ts
