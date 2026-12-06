import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

const composeFile = readFile(new URL("../../../docker-compose.yml", import.meta.url), "utf8");
const envExample = readFile(new URL("../../../.env.example", import.meta.url), "utf8");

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

    expect(compose.match(/DATABASE_URL: \$\{DATABASE_URL:\?Set DATABASE_URL in \.env\}/g)).toHaveLength(3);
    expect(compose).toContain("condition: service_completed_successfully");
    expect(compose).toContain("node apps/api/dist/migrate.js && node apps/api/dist/migrate-auth.js");
    expect(compose).toContain("condition: service_healthy");
  });
});
