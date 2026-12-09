import express from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AccessControlService } from "@cntxt/backend/access-control";
import type { AccessControlRepository } from "@cntxt/backend/access-control";
import { createAccessControlRouter } from "../src/http/routes/access-control";

const servers: Array<ReturnType<ReturnType<typeof express>["listen"]>> = [];
const actor = { id: "admin-1", email: "admin@example.test" };
const protectedRequests: Array<{ method: "GET" | "POST" | "PUT" | "DELETE" | "PATCH"; path: string; body?: unknown }> =
  [
    { method: "GET", path: "/api/admin/roles" },
    { method: "PUT", path: "/api/admin/roles/guest", body: { permissions: ["guest.summary"] } },
    { method: "GET", path: "/api/admin/access-options" },
    { method: "GET", path: "/api/admin/guest-projects" },
    { method: "GET", path: "/api/admin/users" },
    { method: "PATCH", path: "/api/admin/users/user-2", body: { name: "Persona" } },
    { method: "PUT", path: "/api/admin/users/user-2/roles", body: { roles: ["teacher", "student"] } },
    { method: "PUT", path: "/api/admin/users/user-2/roles/guest" },
    { method: "DELETE", path: "/api/admin/users/user-2/roles/guest" },
    {
      method: "PUT",
      path: "/api/admin/guest-access",
      body: { authUserId: "user-2", projectId: "project-1", assigned: true }
    }
  ];

const createService = (isAdministrator = false) => {
  const repository = {
    siteAccessForUser: vi.fn(async () => ({
      isAdmin: false,
      roles: ["guest" as const],
      permissions: ["guest.summary" as const]
    })),
    isAdministrator: vi.fn(async () => isAdministrator),
    configuredRolePermissions: vi.fn(async () => [{ role: "guest" as const, permission: "guest.summary" as const }]),
    siteAccessOptions: vi.fn(async () => ({ users: [], projects: [] })),
    guestProjectOptions: vi.fn(async () => []),
    userDirectory: vi.fn(async (_query, _role, limit, offset) => ({
      total: 0,
      limit,
      offset,
      periods: [],
      people: []
    })),
    updateUserName: vi.fn(async () => undefined),
    updateRolePermissions: vi.fn(async () => undefined),
    updateUserRoles: vi.fn(async () => undefined),
    updateUserRole: vi.fn(async () => undefined),
    updateAdministratorRole: vi.fn(async () => undefined),
    updateAdministratorIdentity: vi.fn(async () => undefined),
    updateGuestProjectAccess: vi.fn(async () => undefined),
    recordBrandingChange: vi.fn(async () => undefined)
  } satisfies AccessControlRepository;
  return { service: new AccessControlService(repository), repository };
};

const startServer = async (service: AccessControlService, isAuthenticated = true) => {
  const app = express();
  app.use(
    createAccessControlRouter(service, async (_request, response) => {
      if (!isAuthenticated) {
        response.status(401).json({ error: { code: "AUTH_REQUIRED" } });
        return null;
      }
      return actor;
    })
  );
  const server = app.listen(0);
  servers.push(server);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected a TCP server address.");
  return `http://127.0.0.1:${address.port}`;
};

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        })
    )
  );
});

describe("Access-control Express routes", () => {
  it("returns the authenticated user's site access without administrator authorization", async () => {
    const { service, repository } = createService();
    const baseUrl = await startServer(service);

    const response = await fetch(`${baseUrl}/api/admin/access`);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      isAdmin: false,
      roles: ["guest"],
      permissions: ["guest.summary"]
    });
    expect(repository.siteAccessForUser).toHaveBeenCalledWith(actor.id);
    expect(repository.isAdministrator).not.toHaveBeenCalled();
  });

  it.each(protectedRequests)(
    "returns 403 for a non-administrator calling $method $path",
    async ({ method, path, body }) => {
      const { service, repository } = createService();
      const baseUrl = await startServer(service);

      const response = await fetch(`${baseUrl}${path}`, {
        method,
        ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {})
      });

      expect(response.status).toBe(403);
      await expect(response.json()).resolves.toMatchObject({ error: { code: "ADMIN_REQUIRED" } });
      expect(repository.isAdministrator).toHaveBeenCalledWith(actor.id);
      expect(repository.configuredRolePermissions).not.toHaveBeenCalled();
      expect(repository.siteAccessOptions).not.toHaveBeenCalled();
      expect(repository.guestProjectOptions).not.toHaveBeenCalled();
      expect(repository.userDirectory).not.toHaveBeenCalled();
      expect(repository.updateUserName).not.toHaveBeenCalled();
      expect(repository.updateRolePermissions).not.toHaveBeenCalled();
      expect(repository.updateUserRoles).not.toHaveBeenCalled();
      expect(repository.updateUserRole).not.toHaveBeenCalled();
      expect(repository.updateGuestProjectAccess).not.toHaveBeenCalled();
    }
  );

  it("returns existing administrator responses and attributes mutations to the authenticated actor", async () => {
    const { service, repository } = createService(true);
    const baseUrl = await startServer(service);

    const rolesResponse = await fetch(`${baseUrl}/api/admin/roles`);
    expect(rolesResponse.status).toBe(200);
    await expect(rolesResponse.json()).resolves.toMatchObject({
      roles: expect.arrayContaining([expect.objectContaining({ code: "guest", permissions: ["guest.summary"] })])
    });

    const optionsResponse = await fetch(`${baseUrl}/api/admin/access-options`);
    expect(optionsResponse.status).toBe(200);
    await expect(optionsResponse.json()).resolves.toEqual({ users: [], projects: [] });

    const guestProjectsResponse = await fetch(`${baseUrl}/api/admin/guest-projects`);
    expect(guestProjectsResponse.status).toBe(200);
    await expect(guestProjectsResponse.json()).resolves.toEqual({ projects: [] });
    expect(repository.guestProjectOptions).toHaveBeenCalledOnce();

    const directoryResponse = await fetch(
      `${baseUrl}/api/admin/users?q=Sebas&role=student&period=2026-1&account=absent&academic=active&limit=25&offset=50`
    );
    expect(directoryResponse.status).toBe(200);
    await expect(directoryResponse.json()).resolves.toEqual({
      total: 0,
      limit: 25,
      offset: 50,
      periods: [],
      people: []
    });
    expect(repository.userDirectory).toHaveBeenCalledWith("Sebas", "student", 25, 50, {
      periodId: "2026-1",
      account: "absent",
      academic: "active"
    });

    const updateResponse = await fetch(`${baseUrl}/api/admin/users/user-2`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Nombre actualizado" })
    });
    expect(updateResponse.status).toBe(200);
    await expect(updateResponse.json()).resolves.toEqual({ updated: true });
    expect(repository.updateUserName).toHaveBeenCalledWith(actor.id, "user-2", "Nombre actualizado");
  });

  it.each(["teacher", "student"])("allows administrator assignment of %s through the API", async (role) => {
    const { service, repository } = createService(true);
    const baseUrl = await startServer(service);

    const response = await fetch(`${baseUrl}/api/admin/users/user-2/roles/${role}`, { method: "PUT" });

    expect(response.status).toBe(200);
    expect(repository.updateUserRole).toHaveBeenCalledWith(actor.id, "user-2", role, true);
  });

  it("atomically accepts a complete ordinary role set and rejects administrator assignment", async () => {
    const { service, repository } = createService(true);
    const baseUrl = await startServer(service);
    const response = await fetch(`${baseUrl}/api/admin/users/user-2/roles`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ roles: ["teacher", "student", "guest"] })
    });

    expect(response.status).toBe(200);
    expect(repository.updateUserRoles).toHaveBeenCalledWith(actor.id, "user-2", ["teacher", "student", "guest"]);

    const protectedRole = await fetch(`${baseUrl}/api/admin/users/user-2/roles`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ roles: ["administrator"] })
    });
    expect(protectedRole.status).toBe(422);
    await expect(protectedRole.json()).resolves.toMatchObject({ error: { code: "PROTECTED_ROLE" } });
  });

  it("rejects malformed atomic role sets", async () => {
    const { service, repository } = createService(true);
    const baseUrl = await startServer(service);
    const response = await fetch(`${baseUrl}/api/admin/users/user-2/roles`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ roles: ["teacher", 4] })
    });

    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "INVALID_ROLE_LIST" } });
    expect(repository.updateUserRoles).not.toHaveBeenCalled();
  });

  it("rejects malformed role permission payloads", async () => {
    const { service, repository } = createService(true);
    const baseUrl = await startServer(service);

    const response = await fetch(`${baseUrl}/api/admin/roles/guest`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ permissions: ["guest.summary", 3] })
    });

    expect(response.status).toBe(422);
    expect(repository.updateRolePermissions).not.toHaveBeenCalled();
  });

  it("rejects invalid people-directory filters", async () => {
    const { service, repository } = createService(true);
    const baseUrl = await startServer(service);
    const response = await fetch(`${baseUrl}/api/admin/users?account=teacher`);

    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "INVALID_USER_DIRECTORY_FILTER" }
    });
    expect(repository.userDirectory).not.toHaveBeenCalled();
  });

  it("requires a trusted actor before running application operations", async () => {
    const { service, repository } = createService();
    const baseUrl = await startServer(service, false);

    const response = await fetch(`${baseUrl}/api/admin/access`);

    expect(response.status).toBe(401);
    expect(repository.siteAccessForUser).not.toHaveBeenCalled();
  });
});
