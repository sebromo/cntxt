import type { Client } from "pg";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BackendEnv } from "../src/env";

const database = vi.hoisted(() => ({ withClient: vi.fn() }));
vi.mock("../src/db/postgres", () => ({ withClient: database.withClient }));

import { hasSitePermission, siteAccessForUser } from "../src/access-control";

const env = {} as BackendEnv;
const clientWith = (query: ReturnType<typeof vi.fn>) => ({ query }) as unknown as Client;

describe("role-based site access", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("grants only the permissions configured for a linked role", async () => {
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

    await expect(siteAccessForUser(env, "guest-account")).resolves.toEqual({
      isAdmin: false,
      roles: ["guest"],
      permissions: ["guest.summary"]
    });
    await expect(hasSitePermission(env, "guest-account", "guest.summary")).resolves.toBe(true);
    await expect(hasSitePermission(env, "guest-account", "academic.import")).resolves.toBe(false);
  });

  it("preserves administrator access independently of editable role permissions", async () => {
    const query = vi.fn(async () => ({ rows: [{ auth_user_id: "admin-account" }], rowCount: 1 }));
    database.withClient.mockImplementation(async (_env: unknown, operation: (client: Client) => Promise<unknown>) =>
      operation(clientWith(query))
    );

    await expect(siteAccessForUser(env, "admin-account")).resolves.toMatchObject({
      isAdmin: true,
      roles: ["administrator"],
      permissions: expect.arrayContaining(["academic.import", "team.submit", "guest.summary"])
    });
    expect(query).toHaveBeenCalledTimes(1);
  });
});
