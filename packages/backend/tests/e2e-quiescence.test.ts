import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const repositoryRoot = join(import.meta.dirname, "../../..");

describe("test-stack API quiescence", () => {
  it("keeps the API running and restores web ingress when the lease is busy", async () => {
    const temporaryDirectory = await mkdtemp(join(tmpdir(), "cntxt-e2e-quiescence-"));
    const fakeNode = join(temporaryDirectory, "node");
    await writeFile(
      fakeNode,
      [
        "#!/usr/bin/env bash",
        'if [[ "$LEASE_MODE" == "locked" ]]; then',
        '  printf "LOCKED\\n"',
        "  exec sleep 60",
        "fi",
        'printf "BUSY\\n"',
        "exit 1"
      ].join("\n"),
      { mode: 0o755 }
    );
    await chmod(fakeNode, 0o755);

    try {
      const harness = `
set -euo pipefail
source "$CNTXT_E2E_ROOT/scripts/e2e-quiescence.sh"
active_api_pid=""
cleanup_harness() {
  if [[ -n "$active_api_pid" ]] && kill -0 "$active_api_pid" 2>/dev/null; then
    kill "$active_api_pid" 2>/dev/null || true
    wait "$active_api_pid" 2>/dev/null || true
  fi
}
trap cleanup_harness EXIT
cntxt_e2e_start_web_ingress() {
  printf "restored\\n" >> "$WEB_MARKER"
  CNTXT_E2E_WEB_PID=""
}
run_case() {
  local mode="$1"
  local expected="$2"
  export LEASE_MODE="$mode"
  sleep 60 &
  active_api_pid=$!
  local api_pid="$active_api_pid"
  local result=0
  if cntxt_e2e_quiesce_api "postgresql://test" "$api_pid" "$LOCK_LOG" "$WEB_LOG"; then
    result=0
  else
    result=$?
  fi
  if [[ "$result" != "$expected" ]]; then
    printf "unexpected quiescence result: %s\\n" "$result" >&2
    return 1
  fi
  if [[ "$mode" == "locked" ]]; then
    if kill -0 "$api_pid" 2>/dev/null || [[ -e "$WEB_MARKER" ]]; then
      printf "successful quiescence did not stop only the API\\n" >&2
      return 1
    fi
    active_api_pid=""
  else
    if ! kill -0 "$api_pid" 2>/dev/null || ! grep -qx restored "$WEB_MARKER"; then
      printf "failed quiescence did not preserve the API and restore web ingress\\n" >&2
      return 1
    fi
    kill "$api_pid"
    wait "$api_pid" 2>/dev/null || true
    active_api_pid=""
  fi
}
run_case locked 0
run_case busy 1
`;
      expect(
        execFileSync("bash", ["-c", harness], {
          cwd: repositoryRoot,
          env: {
            ...process.env,
            CNTXT_E2E_ROOT: repositoryRoot,
            PATH: `${temporaryDirectory}:${process.env.PATH ?? ""}`,
            LOCK_LOG: join(temporaryDirectory, "lock.log"),
            WEB_LOG: join(temporaryDirectory, "web.log"),
            WEB_MARKER: join(temporaryDirectory, "web-restored")
          },
          stdio: "pipe"
        }).toString()
      ).toBe("");
    } finally {
      await rm(temporaryDirectory, { recursive: true, force: true });
    }
  });
});
