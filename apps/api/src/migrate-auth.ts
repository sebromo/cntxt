import "dotenv/config";
import { getMigrations } from "better-auth/db/migration";
import { Pool } from "pg";
import { createAuth } from "./auth";
import { assertPostgres19 } from "@cntxt/backend/database";
import { initialPublicUrlConfiguration } from "./public-url";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required to migrate Better Auth.");

const pool = new Pool({ connectionString, application_name: "cntxt-auth-migrations" });
const publicUrl = initialPublicUrlConfiguration();
const auth = createAuth(pool, {
  mode: "password",
  baseURL: process.env.PUBLIC_URL?.trim()
    ? publicUrl.publicURL
    : (process.env.BETTER_AUTH_URL ?? "http://localhost:3000"),
  secret: process.env.BETTER_AUTH_SECRET ?? "cntxt-auth-schema-migration-only-secret",
  allowedOrigins: process.env.PUBLIC_URL?.trim()
    ? [publicUrl.origin]
    : (process.env.ALLOWED_ORIGIN ?? "http://localhost:5173").split(",").map((value) => value.trim()),
  allowedDomain: "example.invalid"
});

let lockClient: import("pg").PoolClient | undefined;
try {
  await assertPostgres19(pool);
  await pool.query("CREATE SCHEMA IF NOT EXISTS cntxt");
  lockClient = await pool.connect();
  await lockClient.query("SELECT pg_advisory_lock(hashtext('cntxt-schema-migrations'))");
  const migrations = await getMigrations(auth.options);
  await migrations.runMigrations();
  console.info(
    JSON.stringify({
      created: migrations.toBeCreated.map((item) => item.table),
      updated: migrations.toBeAdded.map((item) => item.table)
    })
  );
} catch (error) {
  console.error("Better Auth schema migration failed.", error);
  process.exitCode = 1;
} finally {
  if (lockClient) {
    await lockClient.query("SELECT pg_advisory_unlock(hashtext('cntxt-schema-migrations'))").catch(() => undefined);
    lockClient.release();
  }
  await pool.end();
}
