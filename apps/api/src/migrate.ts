import "dotenv/config";
import { Pool } from "pg";
import { applyMigrations, type BackendEnv } from "@cntxt/backend";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required to apply migrations.");

const pool = new Pool({ connectionString, application_name: "cntxt-migrations" });
const env = { DATABASE_URL: connectionString, PG_POOL: pool } as BackendEnv;

try {
  const authSchema = await pool.query<{ auth_user_table_exists: boolean }>(
    `SELECT to_regclass('cntxt."user"') IS NOT NULL AS auth_user_table_exists`
  );
  if (!authSchema.rows[0]?.auth_user_table_exists) {
    throw new Error("Run Better Auth schema migrations before application SQL migrations.");
  }
  const applied = await applyMigrations(env);
  console.info(JSON.stringify({ applied }, null, 2));
} catch (error) {
  console.error("Database migration failed.", error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
