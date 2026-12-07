import { describe, expect, it } from "vitest";
import {
  AdministratorAuthorizationError,
  isVerifiedAdministratorOperator,
  publicUrlSettingsUpdate,
  runManagementCommand,
  validateAdministratorEmail
} from "../src/installation-management-core";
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

  it("rejects an unverified operator", () => {
    expect(isVerifiedAdministratorOperator({ emailVerified: false }, true)).toBe(false);
  });

  it("rejects an inactive operator", () => {
    expect(isVerifiedAdministratorOperator({ emailVerified: true }, false)).toBe(false);
  });

  it("rejects a non-administrator operator", () => {
    expect(isVerifiedAdministratorOperator({ emailVerified: true }, false)).toBe(false);
  });

  it("accepts a verified, active CNTXT administrator", () => {
    expect(isVerifiedAdministratorOperator({ emailVerified: true }, true)).toBe(true);
    expect(isVerifiedAdministratorOperator(null, true)).toBe(false);
  });

  it("does not grant authorization from an email identity alone", () => {
    expect(isVerifiedAdministratorOperator({ emailVerified: false }, true)).toBe(false);
    expect(isVerifiedAdministratorOperator({ emailVerified: true }, false)).toBe(false);
  });

  it("reports authorization failures without a stack and keeps interactive management open", async () => {
    let message = "";
    const exitCode = await runManagementCommand(
      async () => {
        throw new AdministratorAuthorizationError();
      },
      true,
      (value) => (message = value)
    );
    expect(exitCode).toBe(0);
    expect(message).toBe(
      "Administrator authorization failed.\n\nThe operator must be a verified, active CNTXT administrator.\nNo changes were made."
    );
    expect(message).not.toContain("Error:");
    expect(message).not.toContain(" at ");
  });

  it("returns a nonzero result for non-interactive authorization failures", async () => {
    await expect(
      runManagementCommand(
        async () => {
          throw new AdministratorAuthorizationError();
        },
        false,
        () => undefined
      )
    ).resolves.toBe(1);
  });

  it("preserves diagnostics for unexpected database and runtime failures", async () => {
    let message = "";
    const exitCode = await runManagementCommand(
      async () => {
        throw new Error("Database connection refused");
      },
      true,
      (value) => (message = value)
    );
    expect(exitCode).toBe(1);
    expect(message).toContain("Error: Database connection refused");
    expect(message).toContain("at ");
    expect(message).not.toContain("Administrator authorization failed.");
  });

  it("validates administrator email against exact configured domains", () => {
    expect(validateAdministratorEmail("Admin@institution.example", ["institution.example"])).toBe(
      "admin@institution.example"
    );
    expect(() => validateAdministratorEmail("admin@sub.institution.example", ["institution.example"])).toThrow();
    expect(() => validateAdministratorEmail("admin@attacker.example", ["institution.example"])).toThrow();
  });
});
