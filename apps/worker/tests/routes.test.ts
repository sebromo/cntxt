import { describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";

vi.mock("../src/db/migrations", () => ({
  applyMigrations: vi.fn(),
  inspectDatabase: vi.fn()
}));
vi.mock("../src/sync/sheets", () => ({
  inspectSheetsSeed: vi.fn(),
  syncSheetsToPostgres: vi.fn()
}));

import worker from "../src/index";

const env = {
  ALLOWED_ORIGIN: "https://cntxt.example"
} as Env;

describe("Worker routes", () => {
  it("handles preflight requests with the configured CORS origin", async () => {
    const response = await worker.fetch(
      new Request("https://api.example/api/contexto", {
        method: "OPTIONS",
        headers: { origin: "https://cntxt.example" }
      }),
      env
    );

    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe("https://cntxt.example");
  });

  it("rejects requests from an unapproved origin", async () => {
    const response = await worker.fetch(
      new Request("https://api.example/api/contexto", {
        headers: { origin: "https://untrusted.example" }
      }),
      env
    );

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "ORIGIN_NOT_ALLOWED" }
    });
  });

  it("requires authentication for API routes", async () => {
    const response = await worker.fetch(
      new Request("https://api.example/api/contexto", {
        headers: { origin: "https://cntxt.example" }
      }),
      env
    );

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "AUTH_REQUIRED" }
    });
  });

  it("requires authentication to list saved project drafts", async () => {
    const response = await worker.fetch(
      new Request("https://api.example/api/proyectos/borradores", {
        headers: { origin: "https://cntxt.example" }
      }),
      env
    );

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "AUTH_REQUIRED" }
    });
  });
});
