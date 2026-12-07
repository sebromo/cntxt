import type { Pool, PoolClient } from "pg";
import { ApplicationError } from "../../application/errors";
import type { ActiveImportLeasePort } from "../../application/ports/active-import-lease";

export const ACTIVE_IMPORT_LEASE_NAME = "cntxt-academic-import-processing";

const releaseConnection = (client: PoolClient, error?: unknown): void => {
  client.release(error instanceof Error ? error : undefined);
};

export class PostgresActiveImportLease implements ActiveImportLeasePort {
  constructor(private readonly pool: Pool) {}

  withActiveImportLease<T>(operation: () => Promise<T>): Promise<T> {
    return this.withLease(operation, true);
  }

  withExclusiveImportLease<T>(operation: () => Promise<T>): Promise<T> {
    return this.withLease(operation, false);
  }

  private async withLease<T>(operation: () => Promise<T>, shared: boolean): Promise<T> {
    let client: PoolClient;
    try {
      client = await this.pool.connect();
    } catch {
      throw new ApplicationError("DATABASE_UNAVAILABLE", "No fue posible completar la operación de base de datos.");
    }

    let acquired: boolean;
    try {
      if (shared) {
        const result = await client.query<{ acquired: boolean }>(
          "SELECT pg_try_advisory_lock_shared(hashtextextended($1, 0)) AS acquired",
          [ACTIVE_IMPORT_LEASE_NAME]
        );
        acquired = result.rows[0]?.acquired === true;
      } else {
        await client.query("SELECT pg_advisory_lock(hashtextextended($1, 0))", [ACTIVE_IMPORT_LEASE_NAME]);
        acquired = true;
      }
    } catch (error) {
      releaseConnection(client, error);
      throw new ApplicationError("DATABASE_UNAVAILABLE", "No fue posible completar la operación de base de datos.");
    }

    if (!acquired) {
      client.release();
      throw new ApplicationError(
        "IMPORT_SHUTDOWN_IN_PROGRESS",
        "El servidor está cerrando y no puede iniciar una nueva importación."
      );
    }

    let outcome: { status: "fulfilled"; value: T } | { status: "rejected"; reason: unknown };
    try {
      outcome = { status: "fulfilled", value: await operation() };
    } catch (reason) {
      outcome = { status: "rejected", reason };
    }

    let releaseError: { reason: unknown } | undefined;
    try {
      const result = await client.query<{ released: boolean }>(
        `SELECT pg_advisory_unlock${shared ? "_shared" : ""}(hashtextextended($1, 0)) AS released`,
        [ACTIVE_IMPORT_LEASE_NAME]
      );
      if (result.rows[0]?.released !== true) {
        releaseError = {
          reason: new Error("The active academic-import lease was not held by its PostgreSQL session.")
        };
      }
    } catch (reason) {
      releaseError = { reason };
    }

    if (releaseError) {
      releaseConnection(client, releaseError.reason);
      throw releaseError.reason;
    }
    client.release();
    if (outcome.status === "rejected") throw outcome.reason;
    return outcome.value;
  }
}
