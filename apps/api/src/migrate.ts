import "dotenv/config";
import { Pool } from "pg";
import { applyMigrations, type BackendEnv } from "@cntxt/backend";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required to apply migrations.");

const pool = new Pool({ connectionString, application_name: "cntxt-migrations" });
const env = { DATABASE_URL: connectionString, PG_POOL: pool } as BackendEnv;

try {
  const applied = await applyMigrations(env);
  console.info(JSON.stringify({ applied }, null, 2));
} catch (error) {
  console.error("Database migration failed.", error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
