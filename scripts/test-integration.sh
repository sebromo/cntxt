#!/usr/bin/env bash
set -euo pipefail

: "${CNTXT_IMPORT_TEST_DATABASE_URL:?Set a dedicated test database URL}"

npm run test --workspace @cntxt/backend -- tests/academic-loads.test.ts
