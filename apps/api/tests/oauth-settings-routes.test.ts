import express from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApplicationError } from "@cntxt/backend/shared";
import type { OAuthSettingsService } from "@cntxt/backend/oauth-settings";
import { createOAuthSettingsRouter } from "../src/http/routes/oauth-settings";

const servers: Array<ReturnType<ReturnType<typeof express>["listen"]>> = [];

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

describe("OAuth settings HTTP routes", () => {
  it("serializes application validation errors using the existing status and code", async () => {
    const service: Pick<OAuthSettingsService, "read" | "update"> = {
      read: vi.fn(async () => {
        throw new Error("Not used by this test.");
      }),
      update: vi.fn(async () => {
        throw new ApplicationError("INVALID_AUTH_SETTINGS", "La configuración no es válida.", undefined, "validation");
      })
    };
    const app = express();
    app.use(
      createOAuthSettingsRouter(
        service,
        async () => ({ id: "admin-1", email: "admin@example.test" }),
        (_request, _response, next) => next()
      )
    );
    const server = app.listen(0);
    servers.push(server);
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected an ephemeral TCP server.");

    const response = await fetch(`http://127.0.0.1:${address.port}/api/admin/auth-settings`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({})
    });

    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "INVALID_AUTH_SETTINGS" } });
  });
});
