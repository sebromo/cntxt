import type { Pool } from "pg";

export const revokeMigrationLedgerAccess = async (pool: Pool, applicationRole: string): Promise<void> => {
  await pool.query("REVOKE ALL PRIVILEGES ON TABLE cntxt.schema_migrations FROM PUBLIC");
  const permissionQuery = await pool.query<{ statement: string }>(
    "SELECT format('REVOKE ALL PRIVILEGES ON TABLE cntxt.schema_migrations FROM %I', $1::text) AS statement",
    [applicationRole]
  );
  const statement = permissionQuery.rows[0]?.statement;
  if (!statement) throw new Error("Could not prepare migration-ledger permissions.");
  await pool.query(statement);
};
