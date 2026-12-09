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

  it("preserves administrator access and returns independently assigned ordinary roles", async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes("FROM cntxt.admin_users")) return { rows: [{ auth_user_id: "admin-account" }], rowCount: 1 };
      if (sql.includes("FROM cntxt.site_user_roles")) return { rows: [{ role_code: "teacher" }], rowCount: 1 };
      throw new Error(`Unexpected access-control query: ${sql}`);
    });
    database.withClient.mockImplementation(async (_env: unknown, operation: (client: Client) => Promise<unknown>) =>
      operation(clientWith(query))
    );

    await expect(new PostgresAccessControlRepository(env).siteAccessForUser("admin-account")).resolves.toEqual({
      isAdmin: true,
      roles: ["administrator", "teacher"],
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
    expect(query).toHaveBeenCalledTimes(2);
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

  it("updates a user's display name with an audit record in one transaction", async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes("SELECT name FROM cntxt.")) return { rows: [{ name: "Old Name" }], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    });
    database.withClient.mockImplementation(async (_env: unknown, operation: (client: Client) => Promise<unknown>) =>
      operation(clientWith(query))
    );

    await new PostgresAccessControlRepository(env).updateUserName("admin-1", "user-2", "New Name");

    expect(query.mock.calls.map(([sql]) => String(sql).trim().split(/\s+/).slice(0, 3).join(" "))).toEqual([
      "BEGIN",
      "SELECT name FROM",
      'UPDATE cntxt."user" SET',
      "INSERT INTO cntxt.academic_admin_audit",
      "COMMIT"
    ]);
    expect(query).toHaveBeenCalledWith(expect.stringContaining('SELECT name FROM cntxt."user"'), ["user-2"]);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("user_name_updated"), [
      "admin-1",
      JSON.stringify({ authUserId: "user-2" }),
      "Old Name",
      "New Name"
    ]);
  });

  it("returns account and matching academic identities with period participation in one paged query", async () => {
    const rows = [
      {
        total: 1,
        period_ids: ["2026-1"],
        id: "account:account-1",
        name: "Nombre institucional",
        institutional_identifiers: ["T-1", "S-1"],
        institutional_email: null,
        account: {
          id: "account-1",
          displayName: "Nombre de cuenta",
          email: "person@example.test",
          emailVerified: true
        },
        academic_identities: [
          { type: "teacher", academicId: "T-1", active: true },
          { type: "student", academicId: "S-1", active: true }
        ],
        participations: [
          {
            periodId: "2026-1",
            courseCode: "C-1",
            courseName: "Curso",
            groupId: "G-1",
            groupNumber: "01",
            role: "teacher",
            active: true
          },
          {
            periodId: "2026-1",
            courseCode: "C-2",
            courseName: "Investigación",
            groupId: "G-2",
            groupNumber: "02",
            role: "student",
            active: true
          }
        ],
        assigned_roles: ["guest"],
        is_administrator: false
      }
    ];
    const query = vi.fn(async (sql: string) => {
      expect(sql).toContain("jsonb_agg");
      return { rows, rowCount: 1 };
    });
    database.withClient.mockImplementation(async (_env: unknown, operation: (client: Client) => Promise<unknown>) =>
      operation(clientWith(query))
    );

    const directory = await new PostgresAccessControlRepository(env).userDirectory("", "all", 50, 0, {
      periodId: "",
      account: "all",
      academic: "all"
    });

    expect(query).toHaveBeenCalledOnce();
    expect(query.mock.calls[0]?.[0]).toContain("jsonb_agg");
    expect(query.mock.calls[0]?.[0]).toContain("cntxt.enrollments");
    expect(query.mock.calls[0]?.[0]).toContain("email.override_value, student.student_email_institutional");
    expect(directory).toEqual({
      total: 1,
      limit: 50,
      offset: 0,
      periods: ["2026-1"],
      people: rows.map((row) => ({
        id: row.id,
        name: row.name,
        institutionalIdentifiers: row.institutional_identifiers,
        institutionalEmail: row.institutional_email,
        account: row.account,
        academicIdentities: row.academic_identities,
        participations: row.participations,
        assignedRoles: row.assigned_roles,
        isAdministrator: row.is_administrator
      }))
    });
  });

  const identity = { email: "old@example.test", name: "Old Name" };
  const nextIdentity = { email: "new@example.test", name: "New Name" };
  const identityDatabase = (failAt?: "update" | "audit") => {
    let currentIdentity = { ...identity };
    const auditEntries: Array<{ previous: typeof identity; next: typeof nextIdentity }> = [];
    const createQuery = () => {
      let transactionIdentity = { ...currentIdentity };
      let transactionAuditCount = auditEntries.length;
      let updatedIdentity: typeof identity | undefined;
      return vi.fn(async (sql: string, values?: unknown[]) => {
        if (sql === "BEGIN") {
          transactionIdentity = { ...currentIdentity };
          transactionAuditCount = auditEntries.length;
          updatedIdentity = undefined;
          return { rows: [], rowCount: 0 };
        }
        if (sql.includes("FROM cntxt.admin_users")) {
          return { rows: [{ auth_user_id: "admin-1" }, { auth_user_id: "admin-2" }], rowCount: 2 };
        }
        if (sql.includes('UPDATE cntxt."user"')) {
          if (failAt === "update") throw new Error("identity update failed");
          const email = values?.[1];
          const name = values?.[2];
          const previousEmail = values?.[3];
          const previousName = values?.[4];
          if (
            typeof email !== "string" ||
            typeof name !== "string" ||
            typeof previousEmail !== "string" ||
            typeof previousName !== "string"
          ) {
            throw new Error("The identity update parameters are incomplete.");
          }
          if (currentIdentity.email !== previousEmail || currentIdentity.name !== previousName) {
            return { rows: [], rowCount: 0 };
          }
          currentIdentity = { email, name };
          updatedIdentity = currentIdentity;
          return { rows: [{ id: "admin-2" }], rowCount: 1 };
        }
        if (sql.includes("INSERT INTO cntxt.academic_admin_audit")) {
          if (failAt === "audit") throw new Error("audit write failed");
          auditEntries.push({ previous: JSON.parse(values?.[2] as string), next: JSON.parse(values?.[3] as string) });
          return { rows: [], rowCount: 1 };
        }
        if (sql === "COMMIT") return { rows: [], rowCount: 0 };
        if (sql === "ROLLBACK") {
          if (updatedIdentity && currentIdentity === updatedIdentity) {
            currentIdentity = transactionIdentity;
            auditEntries.length = transactionAuditCount;
          }
          return { rows: [], rowCount: 0 };
        }
        throw new Error(`Unexpected identity update query: ${sql}`);
      });
    };
    return {
      createQuery,
      get currentIdentity() {
        return currentIdentity;
      },
      auditEntries
    };
  };
  const updateIdentity = (next = nextIdentity) =>
    new PostgresAccessControlRepository(env).updateAdministratorIdentity("admin-1", "admin-2", identity, next);

  it("updates the Better Auth identity and records its audit entry in one transaction", async () => {
    const state = identityDatabase();
    const query = state.createQuery();
    database.withClient.mockImplementation(async (_env: unknown, operation: (client: Client) => Promise<unknown>) =>
      operation(clientWith(query))
    );

    await updateIdentity();

    expect(state.currentIdentity).toEqual(nextIdentity);
    expect(state.auditEntries).toEqual([{ previous: identity, next: nextIdentity }]);
    expect(query.mock.calls.map(([sql]) => String(sql).trim().split(/\s+/).slice(0, 3).join(" "))).toEqual([
      "BEGIN",
      "SELECT auth_user_id FROM",
      'UPDATE cntxt."user" SET',
      "INSERT INTO cntxt.academic_admin_audit",
      "COMMIT"
    ]);
  });

  it("rolls back the identity update when writing its audit entry fails", async () => {
    const state = identityDatabase("audit");
    const query = state.createQuery();
    database.withClient.mockImplementation(async (_env: unknown, operation: (client: Client) => Promise<unknown>) =>
      operation(clientWith(query))
    );

    await expect(updateIdentity()).rejects.toThrow("audit write failed");

    expect(state.currentIdentity).toEqual(identity);
    expect(state.auditEntries).toHaveLength(0);
    expect(query).toHaveBeenCalledWith("ROLLBACK");
    expect(query).not.toHaveBeenCalledWith("COMMIT");
  });

  it("does not write an audit entry when the identity update fails", async () => {
    const state = identityDatabase("update");
    const query = state.createQuery();
    database.withClient.mockImplementation(async (_env: unknown, operation: (client: Client) => Promise<unknown>) =>
      operation(clientWith(query))
    );

    await expect(updateIdentity()).rejects.toThrow("identity update failed");

    expect(state.currentIdentity).toEqual(identity);
    expect(state.auditEntries).toHaveLength(0);
    expect(query).not.toHaveBeenCalledWith(expect.stringContaining("INSERT INTO cntxt.academic_admin_audit"));
    expect(query).toHaveBeenCalledWith("ROLLBACK");
  });

  it("rejects a stale concurrent identity change and retains one matching audit entry", async () => {
    const state = identityDatabase();
    database.withClient.mockImplementation(async (_env: unknown, operation: (client: Client) => Promise<unknown>) =>
      operation(clientWith(state.createQuery()))
    );

    const outcomes = await Promise.allSettled([
      updateIdentity({ email: "first@example.test", name: "First Name" }),
      updateIdentity({ email: "second@example.test", name: "Second Name" })
    ]);

    expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
    expect(outcomes.filter((outcome) => outcome.status === "rejected")).toHaveLength(1);
    expect(state.currentIdentity.email).toMatch(/^(first|second)@example\.test$/);
    expect(state.auditEntries).toHaveLength(1);
    expect(state.auditEntries[0]?.next).toEqual(state.currentIdentity);
  });
});
