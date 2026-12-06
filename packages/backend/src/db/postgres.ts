import { Client } from "pg";
import type { BackendEnv } from "../env";
import { ApplicationError } from "../application/errors";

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
