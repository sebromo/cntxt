import { Client, Pool } from "pg";
import type { BackendEnv } from "../env";
import { ApplicationError } from "../application/errors";

export const assertPostgres19 = async (connection: Client | Pool): Promise<void> => {
  const result = await connection.query<{
    server_version_num: string;
    server_version: string;
  }>(`
    SELECT current_setting('server_version_num') AS server_version_num,
      current_setting('server_version') AS server_version
  `);
  const version = result.rows[0];
  const major = version ? Math.floor(Number(version.server_version_num) / 10000) : Number.NaN;
  if (major !== 19) {
    throw new Error(
      `CNTXT requires PostgreSQL 19.x; the connected server reports ${version?.server_version ?? "an unknown version"}.`
    );
  }
};

export const withClient = async <T>(env: BackendEnv, operation: (client: Client) => Promise<T>): Promise<T> => {
  if (env.PG_POOL) {
    let client;
    try {
      client = await env.PG_POOL.connect();
    } catch {
      throw new ApplicationError("DATABASE_UNAVAILABLE", "No fue posible completar la operación de base de datos.");
    }
    try {
      return await operation(client);
    } finally {
      client.release();
    }
  }

  const connectionString = env.DATABASE_URL;
  if (!connectionString) {
    throw new ApplicationError("DATABASE_UNAVAILABLE", "No fue posible completar la operación de base de datos.");
  }
  const client = new Client({ connectionString });
  try {
    await client.connect();
  } catch {
    throw new ApplicationError("DATABASE_UNAVAILABLE", "No fue posible completar la operación de base de datos.");
  }
  try {
    return await operation(client);
  } finally {
    await client.end();
  }
};
