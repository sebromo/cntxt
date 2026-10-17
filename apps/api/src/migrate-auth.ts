import "dotenv/config";
import { getMigrations } from "better-auth/db/migration";
import { Pool } from "pg";
import { createAuth } from "./auth";
import { revokeMigrationLedgerAccess } from "./database-permissions";

const connectionString = process.env.MIGRATION_DATABASE_URL;
if (!connectionString) throw new Error("MIGRATION_DATABASE_URL is required to migrate Better Auth.");
const applicationRole = process.env.CNTXT_APP_USER;
if (!applicationRole) throw new Error("CNTXT_APP_USER is required to restrict migration-ledger access.");

const pool = new Pool({ connectionString, application_name: "cntxt-auth-migrations" });
const baseURL = process.env.BETTER_AUTH_URL ?? "http://localhost:3000";
const auth = createAuth(pool, {
  mode: "google",
  baseURL,
  secret: process.env.BETTER_AUTH_SECRET ?? "cntxt-auth-schema-migration-only-secret",
  googleClientId: process.env.GOOGLE_CLIENT_ID ?? "migration-only-client-id",
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "migration-only-client-secret",
  allowedOrigins: (process.env.ALLOWED_ORIGIN ?? "http://localhost:5173").split(",").map((value) => value.trim()),
  allowedDomain: process.env.GOOGLE_ALLOWED_DOMAINS ?? process.env.GOOGLE_ALLOWED_DOMAIN ?? "example.invalid"
});

let lockClient: import("pg").PoolClient | undefined;
try {
  lockClient = await pool.connect();
  await lockClient.query("SELECT pg_advisory_lock(hashtext('cntxt-schema-migrations'))");
  const migrations = await getMigrations(auth.options);
  await migrations.runMigrations();
  await revokeMigrationLedgerAccess(pool, applicationRole);
  console.info(JSON.stringify({
    created: migrations.toBeCreated.map((item) => item.table),
    updated: migrations.toBeAdded.map((item) => item.table)
  }));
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
