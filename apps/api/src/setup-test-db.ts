import { config as loadDotEnv } from "dotenv";
import { resolve } from "node:path";
import { assertSameDatabaseDifferentRoles } from "./database-safety";
import { setupTestDatabase } from "./test-database";

const currentDirectory = process.cwd();
loadDotEnv({
  path: [
    resolve(currentDirectory, "apps/api/.env"),
    resolve(currentDirectory, ".env"),
    resolve(currentDirectory, "../../.env")
  ]
});

const purpose = process.argv[2];
if (purpose !== "test") {
  throw new Error("Choose the explicit database target: test.");
}

const databaseUrl = process.env.AUTH_TEST_MIGRATION_DATABASE_URL;
const runtimeDatabaseUrl = process.env.AUTH_TEST_DATABASE_URL;
if (!databaseUrl || !runtimeDatabaseUrl) {
  throw new Error("AUTH_TEST_MIGRATION_DATABASE_URL and AUTH_TEST_DATABASE_URL are required.");
}
assertSameDatabaseDifferentRoles(databaseUrl, runtimeDatabaseUrl);

const allowedDomain = process.env.GOOGLE_ALLOWED_DOMAINS ?? process.env.GOOGLE_ALLOWED_DOMAIN ?? "example.test";
const allowedOrigins = (process.env.ALLOWED_ORIGIN ?? "http://localhost:5173")
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);
const periodId = process.env.AUTH_TEST_PERIOD_ID ?? "CNTXT-TEST-2026";
const operationalPeriodId = process.env.AUTH_TEST_OPERATIONAL_PERIOD_ID ?? periodId;

await setupTestDatabase({
  databaseUrl,
  purpose,
  periodId,
  operationalPeriodId,
  allowedDomain,
  authSecret: process.env.BETTER_AUTH_SECRET ?? "cntxt-local-fixture-secret-at-least-32-characters",
  baseURL: process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
  allowedOrigins,
  applicationRole: decodeURIComponent(new URL(runtimeDatabaseUrl).username),
  otherDatabaseUrls: [process.env.DATABASE_URL]
});
