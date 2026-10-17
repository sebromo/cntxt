import { describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";

vi.mock("@cntxt/backend/db/migrations", () => ({
  applyMigrations: vi.fn(),
  inspectDatabase: vi.fn()
}));
import worker, { fetchApi } from "../src/index";

const env = {
  ALLOWED_ORIGIN: "https://cntxt.example"
} as Env;

describe("Worker routes", () => {
  it("does not schedule legacy Sheets synchronization", () => {
    expect("scheduled" in worker).toBe(false);
  });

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

  it("accepts a trusted identity supplied by the Node adapter", async () => {
    const response = await fetchApi(
      new Request("https://api.example/api/auth/me", {
        headers: { origin: "https://cntxt.example" }
      }),
      env,
      { email: "teacher@pascualbravo.edu.co", subject: "google-subject" }
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      user: { email: "teacher@pascualbravo.edu.co", subject: "google-subject" }
    });
  });

  it("does not fall back to bearer authentication when the Node adapter has no session", async () => {
    const response = await fetchApi(
      new Request("https://api.example/api/auth/me", {
        headers: {
          origin: "https://cntxt.example",
          authorization: "Bearer untrusted-token"
        }
      }),
      env,
      null
    );

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "AUTH_REQUIRED" }
    });
  });
});
