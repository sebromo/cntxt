import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

const rolesSql = readFile(new URL("../../../docker/postgres/init/10-cntxt-roles.sql", import.meta.url), "utf8");
const stackScript = readFile(new URL("../../../scripts/docker-test-stack.sh", import.meta.url), "utf8");
const guardLibrary = new URL("../../../scripts/docker-test-stack-guards.sh", import.meta.url).pathname;

const importReason = (lockBusy: string, legacyActive: string) =>
  spawnSync(
    "bash",
    ["-c", 'source "$1"; active_import_reason "$2" "$3"', "test", guardLibrary, lockBusy, legacyActive],
    { encoding: "utf8" }
  );

describe("Docker test PostgreSQL permissions", () => {
  it("grants CONNECT but denies TEMPORARY and CREATE to the app role", async () => {
    const sql = await rolesSql;

    expect(sql).toContain('GRANT CONNECT ON DATABASE :"cntxt_database" TO :"cntxt_migrator_user", :"cntxt_app_user";');
    expect(sql).toContain('REVOKE CONNECT, TEMPORARY ON DATABASE :"cntxt_database" FROM PUBLIC;');
    expect(sql).not.toMatch(/GRANT\s+TEMPORARY\b/i);
    expect(sql).not.toMatch(/GRANT\s+CREATE\b[^;]*cntxt_app_user/i);
  });

  it("rejects TEMPORARY and CREATE privileges on the runtime role", async () => {
    const script = await stackScript;

    expect(script).toContain(
      "OR has_database_privilege(\\$\\$${CNTXT_APP_USER}\\$\\$, current_database(), \\$\\$TEMPORARY\\$\\$)"
    );
    expect(script).toContain(
      "has_database_privilege(\\$\\$${CNTXT_APP_USER}\\$\\$, current_database(), \\$\\$CREATE\\$\\$)"
    );
    expect(script).not.toContain("CREATE TEMP TABLE cntxt_runtime_permission_probe");
    expect(script).toContain(
      "has_table_privilege(\\$\\$${CNTXT_APP_USER}\\$\\$, \\$\\$cntxt.periods\\$\\$, \\$\\$INSERT\\$\\$)"
    );
    expect(script).toContain("VALUES (\\$\\$CNTXT-PERMISSION-PROBE-\\$\\$ || txid_current())");
    expect(script).toContain("WHERE period_id = \\$\\$CNTXT-PERMISSION-PROBE-\\$\\$ || txid_current();");
  });

  it("reconciles database grants on the preserved CSV-test volume before migrations", async () => {
    const script = await stackScript;

    expect(script).toContain("prepare_database_roles");
    expect(script).toContain("/opt/cntxt/prepare-existing.sql");
  });

  it("requires the course-alias migration before accepting the test stack", async () => {
    const script = await stackScript;

    expect(script).toContain("count(*) FROM cntxt.schema_migrations) <> 15");
    expect(script).toContain("max(version) FROM cntxt.schema_migrations) <> 15");
    expect(script).toContain("to_regclass(\\$\\$cntxt.course_aliases\\$\\$) IS NULL");
    expect(script).toContain("to_regclass(\\$\\$cntxt.team_evaluations\\$\\$) IS NULL");
  });

  it("pins reset to the repository Compose file and disposable CSV project", async () => {
    const script = await stackScript;

    expect(script).toContain('compose=("${docker_command[@]}" compose --file "$root_dir/docker-compose.yml"');
    expect(script).toContain("--project-name cntxt-csv-test");
    expect(script).toContain('"${compose[@]}" down --timeout 60 --volumes --remove-orphans');
  });
});

describe("Docker test active-import detection", () => {
  it.each([
    ["t", "false", "advisory_lock"],
    ["true", "f", "advisory_lock"],
    ["false", "t", "active_import_transaction"],
    ["f", "true", "active_import_transaction"],
    ["f", "false", ""],
    ["false", "f", ""]
  ])("handles PostgreSQL booleans %s and %s", (lockBusy, legacyActive, reason) => {
    const result = importReason(lockBusy, legacyActive);

    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe(reason);
  });

  it("fails closed if the query result is not a PostgreSQL boolean", () => {
    const result = importReason("unknown", "false");

    expect(result.status).toBe(2);
    expect(result.stderr).toContain("Unexpected PostgreSQL boolean value");
  });
});
