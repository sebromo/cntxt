import type { Client } from "pg";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BackendEnv } from "../../../src/env";

const database = vi.hoisted(() => ({ withClient: vi.fn() }));
vi.mock("../../../src/db/postgres", () => ({ withClient: database.withClient }));

import { PostgresAccessControlRepository } from "../../../src/infrastructure/postgres/repositories/access-control-repository";

const env = {} as BackendEnv;
const clientWith = (query: ReturnType<typeof vi.fn>) => ({ query }) as unknown as Client;

describe("PostgresAccessControlRepository", () => {
  beforeEach(() => vi.clearAllMocks());

  it("resolves role-derived permissions and applies domain role ordering", async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes("FROM cntxt.admin_users")) return { rows: [], rowCount: 0 };
      if (sql.includes("SELECT DISTINCT permission.permission_code")) {
        return { rows: [{ permission_code: "guest.summary" }], rowCount: 1 };
      }
      if (sql.includes("SELECT role_code FROM cntxt.site_user_roles")) {
        return { rows: [{ role_code: "guest" }], rowCount: 1 };
      }
      throw new Error(`Unexpected access-control query: ${sql}`);
    });
    database.withClient.mockImplementation(async (_env: unknown, operation: (client: Client) => Promise<unknown>) =>
      operation(clientWith(query))
    );

    await expect(new PostgresAccessControlRepository(env).siteAccessForUser("guest-account")).resolves.toEqual({
      isAdmin: false,
      roles: ["guest"],
      permissions: ["guest.summary"]
    });
  });

  it("preserves administrator access independently of editable role permissions", async () => {
    const query = vi.fn(async () => ({ rows: [{ auth_user_id: "admin-account" }], rowCount: 1 }));
    database.withClient.mockImplementation(async (_env: unknown, operation: (client: Client) => Promise<unknown>) =>
      operation(clientWith(query))
    );

    await expect(new PostgresAccessControlRepository(env).siteAccessForUser("admin-account")).resolves.toEqual({
      isAdmin: true,
      roles: ["administrator"],
      permissions: [
        "academic.import",
        "academic.manage",
        "project.register",
        "project.evaluate",
        "results.view_assigned",
        "results.view_own",
        "results.view_all",
        "team.submit",
        "team.choose",
        "guest.summary"
      ]
    });
    expect(query).toHaveBeenCalledOnce();
  });

  it("writes role permissions and audit attribution in one transaction", async () => {
    const query = vi.fn(async (sql: string) => ({ rows: [], rowCount: sql === "BEGIN" ? 0 : 1 }));
    database.withClient.mockImplementation(async (_env: unknown, operation: (client: Client) => Promise<unknown>) =>
      operation(clientWith(query))
    );

    await new PostgresAccessControlRepository(env).updateRolePermissions("admin-1", "guest", ["guest.summary"]);

    expect(query.mock.calls.map(([sql]) => String(sql).trim().split(/\s+/).slice(0, 3).join(" "))).toEqual([
      "BEGIN",
      "DELETE FROM cntxt.site_role_permissions",
      "INSERT INTO cntxt.site_role_permissions",
      "INSERT INTO cntxt.academic_admin_audit",
      "COMMIT"
    ]);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("role_permissions_updated"), [
      "admin-1",
      JSON.stringify({ role: "guest" }),
      JSON.stringify(["guest.summary"])
    ]);
  });

  it("rolls back when removing the final administrator", async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes("user_account")) return { rows: [{ id: "admin-1" }], rowCount: 1 };
      if (sql.includes("SELECT auth_user_id FROM cntxt.admin_users")) {
        return { rows: [{ auth_user_id: "admin-1" }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    });
    database.withClient.mockImplementation(async (_env: unknown, operation: (client: Client) => Promise<unknown>) =>
      operation(clientWith(query))
    );

    await expect(
      new PostgresAccessControlRepository(env).updateUserRole("admin-1", "admin-1", "administrator", false)
    ).rejects.toMatchObject({ code: "LAST_ADMIN_REQUIRED" });
    expect(query).toHaveBeenCalledWith("ROLLBACK");
  });

  it("records administrator identity changes with actor attribution in a transaction", async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes("SELECT auth_user_id FROM cntxt.admin_users")) {
        return { rows: [{ auth_user_id: "admin-1" }, { auth_user_id: "admin-2" }], rowCount: 2 };
      }
      return { rows: [], rowCount: 1 };
    });
    database.withClient.mockImplementation(async (_env: unknown, operation: (client: Client) => Promise<unknown>) =>
      operation(clientWith(query))
    );

    await new PostgresAccessControlRepository(env).recordAdministratorIdentityChange(
      "admin-1",
      "admin-2",
      { email: "old@example.test", name: "Old Name" },
      { email: "new@example.test", name: "New Name" }
    );

    expect(query).toHaveBeenCalledWith(expect.stringContaining("administrator_identity_updated"), [
      "admin-1",
      "admin-2",
      JSON.stringify({ email: "old@example.test", name: "Old Name" }),
      JSON.stringify({ email: "new@example.test", name: "New Name" })
    ]);
    expect(query).toHaveBeenCalledWith("COMMIT");
  });
});
