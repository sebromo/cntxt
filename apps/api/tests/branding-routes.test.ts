import express from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SITE_BRANDING_THEME } from "@cntxt/shared";
import { ApplicationError } from "@cntxt/backend/shared";
import type { BrandingService } from "@cntxt/backend/branding";
import { createBrandingRouter } from "../src/http/routes/branding";

const servers: Array<ReturnType<ReturnType<typeof express>["listen"]>> = [];
const actor = { id: "admin-1", email: "admin@example.test" };

const startServer = async (service: Partial<BrandingService>) => {
  const app = express();
  app.use(express.json({ limit: "16kb" }));
  app.use(
    createBrandingRouter(
      service as BrandingService,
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

describe("Branding Express routes", () => {
  it("keeps logo metadata public and returns a no-cache image", async () => {
    const siteBranding = vi.fn(async () => ({
      logoUrl: "/api/site/branding/logo",
      bannerUrl: "/api/site/branding/banner",
      theme: DEFAULT_SITE_BRANDING_THEME
    }));
    const readLogo = vi.fn(async () => ({
      content: new Uint8Array([1, 2, 3]),
      mimeType: "image/png" as const
    }));
    const readBanner = vi.fn(async () => ({
      content: new Uint8Array([4, 5, 6]),
      mimeType: "image/jpeg" as const
    }));
    const baseUrl = await startServer({ siteBranding, readLogo, readBanner });

    const metadata = await fetch(`${baseUrl}/api/site/branding`);
    const image = await fetch(`${baseUrl}/api/site/branding/logo`);
    const banner = await fetch(`${baseUrl}/api/site/branding/banner`);

    expect(metadata.status).toBe(200);
    await expect(metadata.json()).resolves.toEqual({
      logoUrl: "/api/site/branding/logo",
      bannerUrl: "/api/site/branding/banner",
      theme: DEFAULT_SITE_BRANDING_THEME
    });
    expect(image.status).toBe(200);
    expect(image.headers.get("content-type")).toBe("image/png");
    expect(image.headers.get("x-content-type-options")).toBe("nosniff");
    expect(image.headers.get("cache-control")).toBe("no-cache");
    expect(banner.status).toBe(200);
    expect(banner.headers.get("content-type")).toBe("image/jpeg");
  });

  it("authorizes administrators before accepting logo bytes", async () => {
    const assertAdministrator = vi.fn(async () => {
      throw new ApplicationError("ADMIN_REQUIRED", "Se requiere autorización administrativa.");
    });
    const updateLogo = vi.fn(async () => ({
      logoUrl: "/api/site/branding/logo",
      bannerUrl: null,
      theme: DEFAULT_SITE_BRANDING_THEME
    }));
    const baseUrl = await startServer({ assertAdministrator, updateLogo });
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array([1, 2, 3])]), "logo.png");

    const response = await fetch(`${baseUrl}/api/admin/branding/logo`, {
      method: "PUT",
      headers: { origin: "https://cntxt.example" },
      body: form
    });

    expect(response.status).toBe(403);
    expect(updateLogo).not.toHaveBeenCalled();
  });

  it("maps application validation errors without importing domain policy errors", async () => {
    const updateLogo = vi.fn(async () => {
      throw new ApplicationError("INVALID_LOGO", "El logo no es válido.", undefined, "validation");
    });
    const baseUrl = await startServer({ assertAdministrator: vi.fn(async () => undefined), updateLogo });
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array([1, 2, 3])]), "logo.png");

    const response = await fetch(`${baseUrl}/api/admin/branding/logo`, {
      method: "PUT",
      headers: { origin: "https://cntxt.example" },
      body: form
    });

    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "INVALID_LOGO" } });
  });

  it("authorizes administrators before accepting branding theme updates", async () => {
    const assertAdministrator = vi.fn(async () => {
      throw new ApplicationError("ADMIN_REQUIRED", "Se requiere autorización administrativa.");
    });
    const updateTheme = vi.fn(async () => ({
      logoUrl: null,
      bannerUrl: null,
      theme: DEFAULT_SITE_BRANDING_THEME
    }));
    const baseUrl = await startServer({ assertAdministrator, updateTheme });

    const response = await fetch(`${baseUrl}/api/admin/branding/theme`, {
      method: "PUT",
      headers: { origin: "https://cntxt.example", "content-type": "application/json" },
      body: JSON.stringify(DEFAULT_SITE_BRANDING_THEME)
    });

    expect(response.status).toBe(403);
    expect(updateTheme).not.toHaveBeenCalled();
  });

  it("maps invalid branding themes to a validation response", async () => {
    const updateTheme = vi.fn(async () => {
      throw new ApplicationError(
        "INVALID_BRANDING_THEME",
        "La paleta no cumple el contraste.",
        undefined,
        "validation"
      );
    });
    const baseUrl = await startServer({ assertAdministrator: vi.fn(async () => undefined), updateTheme });

    const response = await fetch(`${baseUrl}/api/admin/branding/theme`, {
      method: "PUT",
      headers: { origin: "https://cntxt.example", "content-type": "application/json" },
      body: JSON.stringify(DEFAULT_SITE_BRANDING_THEME)
    });

    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "INVALID_BRANDING_THEME" } });
  });
});
