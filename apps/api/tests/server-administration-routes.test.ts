import express from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApplicationError } from "@cntxt/backend/shared";
import type { ServerAdministrationService, ServerSettings } from "@cntxt/backend/server-administration";
import { createServerAdministrationRouter } from "../src/http/routes/server-administration";

const servers: Array<ReturnType<ReturnType<typeof express>["listen"]>> = [];
const actor = { id: "admin-1", email: "admin@example.test" };

const startServer = async (service: Partial<ServerAdministrationService>) => {
  const app = express();
  app.use(
    createServerAdministrationRouter(
      service as ServerAdministrationService,
      async () => actor,
      (request, response, next) => {
        if (request.get("origin") !== "https://cntxt.example") {
          response.status(403).json({ error: { code: "ORIGIN_NOT_ALLOWED" } });
          return;
        }
        next();
      }
    )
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

describe("Server-administration Express routes", () => {
  it("serves maintenance status through the application service", async () => {
    const maintenanceStatus = vi.fn(async () => ({ enabled: false, message: "Mantenimiento" }));
    const baseUrl = await startServer({ maintenanceStatus });

    const response = await fetch(`${baseUrl}/api/site/maintenance`);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ enabled: false, message: "Mantenimiento" });
    expect(maintenanceStatus).toHaveBeenCalledOnce();
  });

  it("requires an allowed origin for settings mutations", async () => {
    const updateGeneral = vi.fn(async (): Promise<ServerSettings> => ({
      general: { supportContact: "", supportEmail: "", institutionalContact: "" },
      sessions: { lifetimeMinutes: 10080, refreshMinutes: 1440 },
      maintenance: { enabled: false, message: "Mantenimiento" },
      settingsVersion: 1,
      updatedAt: "2026-01-01T00:00:00.000Z"
    }));
    const baseUrl = await startServer({ updateGeneral });

    const response = await fetch(`${baseUrl}/api/admin/server/general`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ supportContact: "", supportEmail: "", institutionalContact: "" })
    });

    expect(response.status).toBe(403);
    expect(updateGeneral).not.toHaveBeenCalled();
  });

  it("maps application admin authorization failures to forbidden", async () => {
    const read = vi.fn(async () => {
      throw new ApplicationError("ADMIN_REQUIRED", "Se requiere autorización de administrador del sitio.");
    });
    const baseUrl = await startServer({ read });

    const response = await fetch(`${baseUrl}/api/admin/server/settings`);

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "ADMIN_REQUIRED" } });
  });

  it("maps translated settings validation failures to the existing response", async () => {
    const updateGeneral = vi.fn(async () => {
      throw new ApplicationError("INVALID_SERVER_SETTINGS", "La configuración no es válida.", undefined, "validation");
    });
    const baseUrl = await startServer({ updateGeneral });

    const response = await fetch(`${baseUrl}/api/admin/server/general`, {
      method: "PUT",
      headers: { origin: "https://cntxt.example", "content-type": "application/json" },
      body: JSON.stringify({})
    });

    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "INVALID_SERVER_SETTINGS" } });
  });
});
