import { Client } from "pg";
import { ApplicationError } from "../../application/errors";
import type { ActiveImportLeasePort } from "../../application/ports/active-import-lease";

export const ACTIVE_IMPORT_LEASE_NAME = "cntxt-academic-import-processing";

export class PostgresActiveImportLease implements ActiveImportLeasePort {
  constructor(private readonly connectionString: string) {}

  withActiveImportLease<T>(operation: () => Promise<T>): Promise<T> {
    return this.withLease(operation, true);
  }

  withExclusiveImportLease<T>(operation: () => Promise<T>): Promise<T> {
    return this.withLease(operation, false);
  }

  private async withLease<T>(operation: () => Promise<T>, shared: boolean): Promise<T> {
    const client = new Client({
      connectionString: this.connectionString,
      application_name: "cntxt-active-import-lease"
    });
    try {
      await client.connect();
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
    } catch {
      await client.end();
      throw new ApplicationError("DATABASE_UNAVAILABLE", "No fue posible completar la operación de base de datos.");
    }

    if (!acquired) {
      await client.end();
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

    let releaseError: unknown;
    try {
      const result = await client.query<{ released: boolean }>(
        `SELECT pg_advisory_unlock${shared ? "_shared" : ""}(hashtextextended($1, 0)) AS released`,
        [ACTIVE_IMPORT_LEASE_NAME]
      );
      if (result.rows[0]?.released !== true) {
        releaseError = new Error("The active academic-import lease was not held by its PostgreSQL session.");
      }
    } catch (reason) {
      releaseError = reason;
    }

    try {
      await client.end();
    } catch (reason) {
      releaseError ??= reason;
    }
    if (releaseError !== undefined) throw releaseError;
    if (outcome.status === "rejected") throw outcome.reason;
    return outcome.value;
  }
}
