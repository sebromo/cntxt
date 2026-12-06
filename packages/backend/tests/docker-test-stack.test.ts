import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

const stackScript = readFile(new URL("../../../scripts/docker-test-stack.sh", import.meta.url), "utf8");
const guardLibrary = new URL("../../../scripts/docker-test-stack-guards.sh", import.meta.url).pathname;
const composeFile = readFile(new URL("../../../docker-compose.yml", import.meta.url), "utf8");
const csvTestComposeFile = readFile(new URL("../../../docker-compose.csv-test.yml", import.meta.url), "utf8");
const envExample = readFile(new URL("../../../.env.example", import.meta.url), "utf8");

const importReason = (lockBusy: string, legacyActive: string) =>
  spawnSync(
    "bash",
    ["-c", 'source "$1"; active_import_reason "$2" "$3"', "test", guardLibrary, lockBusy, legacyActive],
    { encoding: "utf8" }
  );

describe("Docker PostgreSQL configuration", () => {
  it("initializes one UTF-8 cntxt database and does not publish its port", async () => {
    const compose = await composeFile;
    const env = await envExample;
    const databaseService = compose.slice(compose.indexOf("  db:"), compose.indexOf("  migrate:"));
    const databaseSettings = env.split("# Application")[0] ?? "";
    const databaseSettingNames = databaseSettings.match(/^[A-Z_]+=/gm)?.map((line) => line.slice(0, -1)) ?? [];

    expect(databaseSettingNames).toEqual(["POSTGRES_DB", "POSTGRES_USER", "POSTGRES_PASSWORD", "DATABASE_URL"]);
    expect(databaseSettings).toMatch(/^POSTGRES_DB=cntxt$/m);
    expect(databaseSettings).toMatch(/^POSTGRES_USER=cntxt$/m);
    expect(databaseSettings).toMatch(/^DATABASE_URL=postgresql:\/\/cntxt:.*@db:5432\/cntxt$/m);
    expect(env).not.toMatch(/MIGRATION_DATABASE_URL|CNTXT_DB_NAME|CNTXT_MIGRATOR_|CNTXT_APP_/);
    expect(databaseService).toContain("image: cntxt-postgres:local");
    const postgresDockerfile = await readFile(new URL("../../../Dockerfile.postgres", import.meta.url), "utf8");
    expect(postgresDockerfile).toContain(
      "postgres:19.0-alpine3.24@sha256:cac45fb483caee3668946088a1c0532db89d5285c28dbfeac889b4068296e06f"
    );
    expect(databaseService).toContain("POSTGRES_INITDB_ARGS: --encoding=UTF8");
    expect(databaseService).toContain("PGDATA: /var/lib/postgresql/19/docker");
    expect(databaseService).toContain("cntxt-postgres:/var/lib/postgresql");
    expect(databaseService).not.toContain("ports:");
    expect(compose).not.toMatch(/CNTXT_DB_NAME|CNTXT_MIGRATOR|CNTXT_APP_|MIGRATION_DATABASE_URL/);
  });

  it("runs migrations through DATABASE_URL before starting the API", async () => {
    const compose = await composeFile;
    const script = await stackScript;

    expect(compose.match(/DATABASE_URL: \$\{DATABASE_URL:\?Set DATABASE_URL in \.env\}/g)).toHaveLength(3);
    expect(compose).toContain("condition: service_completed_successfully");
    expect(compose).toContain("node apps/api/dist/migrate.js && node apps/api/dist/migrate-auth.js");
    expect(compose).toContain("condition: service_healthy");
    expect(script).toContain('psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"');
    expect(script).toContain("current_setting(\\$\\$server_version_num\\$\\$)::integer / 10000 <> 19");
    expect(script).toContain(
      "current_setting(\\$\\$data_directory\\$\\$) <> \\$\\$/var/lib/postgresql/19/docker\\$\\$"
    );
    expect(script).toContain('if [[ "$runtime_user" != "cntxt" ]]');
    expect(script).toContain("VALUES (\\$\\$CNTXT-PERMISSION-PROBE-\\$\\$ || txid_current())");
    expect(script).toContain("WHERE period_id = \\$\\$CNTXT-PERMISSION-PROBE-\\$\\$ || txid_current();");
  });

  it("requires the course-alias migration before accepting the test stack", async () => {
    const script = await stackScript;

    expect(script).toContain("count(*) FROM cntxt.schema_migrations) <> 16");
    expect(script).toContain("max(version) FROM cntxt.schema_migrations) <> 16");
    expect(script).toContain("to_regclass(\\$\\$cntxt.course_aliases\\$\\$) IS NULL");
    expect(script).toContain("to_regclass(\\$\\$cntxt.team_evaluations\\$\\$) IS NULL");
  });

  it("pins reset to the repository Compose file and disposable CSV project", async () => {
    const script = await stackScript;
    const csvTestCompose = await csvTestComposeFile;

    expect(script).toContain('compose=("${docker_command[@]}" compose --file "$root_dir/docker-compose.yml"');
    expect(script).toContain('--file "$root_dir/docker-compose.csv-test.yml"');
    expect(script).toContain("--project-name cntxt-csv-test");
    expect(script).toContain('"${compose[@]}" down --timeout 60 --volumes --remove-orphans');
    expect(csvTestCompose).toContain("name: cntxt-csv-test-postgres19");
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
