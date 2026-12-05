import "dotenv/config";
import { Pool } from "pg";
import { applyMigrations, type BackendEnv } from "@cntxt/backend";
import { revokeMigrationLedgerAccess } from "./database-permissions";

const connectionString = process.env.MIGRATION_DATABASE_URL;
if (!connectionString) throw new Error("MIGRATION_DATABASE_URL is required to apply migrations.");
const applicationRole = process.env.CNTXT_APP_USER;
if (!applicationRole) throw new Error("CNTXT_APP_USER is required to restrict migration-ledger access.");

const pool = new Pool({ connectionString, application_name: "cntxt-migrations" });
const env = { DATABASE_URL: connectionString, PG_POOL: pool } as BackendEnv;

try {
  const applied = await applyMigrations(env);
  await revokeMigrationLedgerAccess(pool, applicationRole);
  console.info(JSON.stringify({ applied }, null, 2));
} catch (error) {
  console.error("Database migration failed.", error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
