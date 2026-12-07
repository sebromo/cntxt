import { describe, expect, it } from "vitest";
import { publicUrlSettingsUpdate, validateAdministratorEmail } from "../src/installation-management-core";
import type { OAuthSettingsView } from "@cntxt/backend/oauth-settings";

const settings: OAuthSettingsView = {
  authBaseURL: "https://old.example.test",
  allowedOrigins: ["https://old.example.test"],
  allowedDomains: ["institution.example"],
  passwordEnabled: true,
  googleClientId: "google-client",
  googleConfigured: true,
  redirectUri: "https://old.example.test/api/auth/callback/google",
  settingsVersion: 3,
  updatedAt: "2026-01-01T00:00:00.000Z"
};

describe("installation management configuration", () => {
  it("changes the public URL and browser origin without changing email policy or provider credentials", () => {
    expect(publicUrlSettingsUpdate(settings, "https://new.example.test/")).toEqual({
      authBaseURL: "https://new.example.test",
      allowedOrigins: ["https://new.example.test"],
      allowedDomains: settings.allowedDomains,
      passwordEnabled: true,
      googleClientId: "google-client",
      googleClientSecret: "",
      clearGoogleClient: false
    });
  });

  it("validates administrator email against exact configured domains", () => {
    expect(validateAdministratorEmail("Admin@institution.example", ["institution.example"])).toBe(
      "admin@institution.example"
    );
    expect(() => validateAdministratorEmail("admin@sub.institution.example", ["institution.example"])).toThrow();
    expect(() => validateAdministratorEmail("admin@attacker.example", ["institution.example"])).toThrow();
  });
});
