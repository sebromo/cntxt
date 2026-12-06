import express from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AccessControlService } from "@cntxt/backend/application/access-control/access-control-service";
import { createAccessControlRouter } from "../src/http/routes/access-control";

const servers: Array<ReturnType<ReturnType<typeof express>["listen"]>> = [];
const actor = { id: "admin-1", email: "admin@example.test" };

const startServer = async (service: Partial<AccessControlService>, isAuthenticated = true) => {
  const app = express();
  app.use(
    createAccessControlRouter(service as AccessControlService, async (_request, response) => {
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
  it("returns the authenticated user's site access through the application service", async () => {
    const siteAccessForUser = vi.fn(async () => ({
      isAdmin: false,
      roles: ["guest" as const],
      permissions: ["guest.summary" as const]
    }));
    const baseUrl = await startServer({ siteAccessForUser });

    const response = await fetch(`${baseUrl}/api/admin/access`);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      isAdmin: false,
      roles: ["guest"],
      permissions: ["guest.summary"]
    });
    expect(siteAccessForUser).toHaveBeenCalledWith(actor.id);
  });

  it("denies role administration before reading role settings for a non-admin", async () => {
    const isAdministrator = vi.fn(async () => false);
    const roleSettings = vi.fn();
    const baseUrl = await startServer({ isAdministrator, roleSettings });

    const response = await fetch(`${baseUrl}/api/admin/roles`);

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "ADMIN_REQUIRED" } });
    expect(roleSettings).not.toHaveBeenCalled();
  });

  it("validates and delegates explicit student identity linking", async () => {
    const isAdministrator = vi.fn(async () => true);
    const linkStudentIdentity = vi.fn(async () => undefined);
    const baseUrl = await startServer({ isAdministrator, linkStudentIdentity });

    const response = await fetch(`${baseUrl}/api/admin/student-links`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ studentId: "student-1", authUserId: "identity-1" })
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ linked: true });
    expect(linkStudentIdentity).toHaveBeenCalledWith(actor.id, "student-1", "identity-1");
  });

  it("rejects malformed role permission payloads", async () => {
    const isAdministrator = vi.fn(async () => true);
    const updateRolePermissions = vi.fn();
    const baseUrl = await startServer({ isAdministrator, updateRolePermissions });

    const response = await fetch(`${baseUrl}/api/admin/roles/guest`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ permissions: ["guest.summary", 3] })
    });

    expect(response.status).toBe(422);
    expect(updateRolePermissions).not.toHaveBeenCalled();
  });

  it("requires a trusted actor before running application operations", async () => {
    const siteAccessForUser = vi.fn();
    const baseUrl = await startServer({ siteAccessForUser }, false);

    const response = await fetch(`${baseUrl}/api/admin/access`);

    expect(response.status).toBe(401);
    expect(siteAccessForUser).not.toHaveBeenCalled();
  });
});
