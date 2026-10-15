import { Client } from "pg";
import type { Env } from "../env";
import { HttpError } from "../errors";

export const withClient = async <T>(
  env: Env,
  operation: (client: Client) => Promise<T>
): Promise<T> => {
  const client = new Client({ connectionString: env.HYPERDRIVE.connectionString });
  try {
    await client.connect();
  } catch {
    throw new HttpError(503, "DATABASE_UNAVAILABLE", "No fue posible completar la operación de base de datos.");
  }
  try {
    return await operation(client);
  } finally {
    await client.end();
  }
};
