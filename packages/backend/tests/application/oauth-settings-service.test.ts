import { describe, expect, it, vi } from "vitest";
import { OAuthSettingsService } from "../../src/application/oauth-settings/oauth-settings-service";
import type { OAuthSettingsRepository } from "../../src/application/ports/oauth-settings-repository";
import type { SiteAuthorizationPort } from "../../src/application/ports/site-authorization";
import type { OAuthSettingsView } from "../../src/domain/server-administration/oauth-settings-policy";

const settings: OAuthSettingsView = {
  authBaseURL: "https://auth.example.test",
  allowedOrigins: ["https://web.example.test"],
  allowedDomains: ["example.test"],
  passwordEnabled: true,
  googleClientId: "",
  googleConfigured: false,
  redirectUri: "https://auth.example.test/api/auth/callback/google",
  settingsVersion: 1,
  updatedAt: "2026-01-01T00:00:00.000Z"
};

describe("OAuthSettingsService", () => {
  it("translates OAuth policy errors into validation application errors", async () => {
    const repository: OAuthSettingsRepository = {
      initialize: vi.fn(async () => undefined),
      read: vi.fn(async () => settings),
      update: vi.fn(async () => settings)
    };
    const authorization: SiteAuthorizationPort = {
      hasPermission: vi.fn(async () => true),
      isAdministrator: vi.fn(async () => true)
    };
    const service = new OAuthSettingsService(repository, authorization);

    await expect(service.update("admin-1", { authBaseURL: "not-a-url" })).rejects.toMatchObject({
      code: "INVALID_AUTH_SETTINGS",
      kind: "validation"
    });
    expect(repository.update).not.toHaveBeenCalled();
  });
});
