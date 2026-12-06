import { describe, expect, it } from "vitest";
import { createCipheriv, randomBytes } from "node:crypto";
import { decryptOAuthSecret, encryptOAuthSecret } from "../src/oauth-settings";
import { normalizeOAuthSettings } from "@cntxt/backend/domain/server-administration/oauth-settings-policy";

const authSecret = "cntxt-test-auth-secret-with-more-than-32-characters";
const legacyKey = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

describe("OAuth settings security", () => {
  it("encrypts Google secrets with an HKDF-derived authenticated key", () => {
    const encrypted = encryptOAuthSecret("google-client-secret", authSecret);
    expect(encrypted.startsWith("v2.")).toBe(true);
    expect(encrypted).not.toContain("google-client-secret");
    expect(decryptOAuthSecret(encrypted, authSecret)).toBe("google-client-secret");
    expect(() => decryptOAuthSecret(encrypted, `${authSecret}-wrong`)).toThrow();
  });

  it("reads legacy ciphertext only when the optional legacy key is provided", () => {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", Buffer.from(legacyKey, "hex"), iv);
    const ciphertext = Buffer.concat([cipher.update("old-google-secret", "utf8"), cipher.final()]);
    const encoded = [
      "v1",
      iv.toString("base64url"),
      cipher.getAuthTag().toString("base64url"),
      ciphertext.toString("base64url")
    ].join(".");

    expect(decryptOAuthSecret(encoded, authSecret, legacyKey)).toBe("old-google-secret");
    expect(() => decryptOAuthSecret(encoded, authSecret)).toThrow(/LEGACY_AUTH_SETTINGS_ENCRYPTION_KEY/);
  });

  it("normalizes a domain list and requires secure exact origins", () => {
    expect(
      normalizeOAuthSettings({
        authBaseURL: "https://auth.example.test",
        allowedOrigins: ["https://web.example.test/", "https://admin.example.test"],
        allowedDomains: ["@Example.edu", "partner.test"],
        passwordEnabled: true,
        googleClientId: "client-id"
      })
    ).toEqual({
      authBaseURL: "https://auth.example.test",
      allowedOrigins: ["https://web.example.test", "https://admin.example.test"],
      allowedDomains: ["example.edu", "partner.test"],
      passwordEnabled: true,
      googleClientId: "client-id"
    });
  });

  it("allows an empty initial domain policy but never enables Google without one", () => {
    const initial = normalizeOAuthSettings({
      authBaseURL: "http://localhost:3000",
      allowedOrigins: ["http://localhost:5173"],
      allowedDomains: [],
      passwordEnabled: true,
      googleClientId: ""
    });
    expect(initial.allowedDomains).toEqual([]);
    expect(() =>
      normalizeOAuthSettings({
        authBaseURL: "https://auth.example.test",
        allowedOrigins: ["https://web.example.test"],
        allowedDomains: [],
        passwordEnabled: true,
        googleClientId: "google-client"
      })
    ).toThrow("al menos un dominio");
  });

  it("rejects insecure public URLs, wildcard origins, invalid domains, and no login method", () => {
    const settings = {
      authBaseURL: "https://auth.example.test",
      allowedOrigins: ["https://web.example.test"],
      allowedDomains: ["example.test"],
      passwordEnabled: true,
      googleClientId: ""
    };
    expect(() => normalizeOAuthSettings({ ...settings, authBaseURL: "http://auth.example.test" })).toThrow(/HTTPS/);
    expect(() => normalizeOAuthSettings({ ...settings, allowedOrigins: ["*"] })).toThrow();
    expect(() => normalizeOAuthSettings({ ...settings, allowedDomains: ["*.example.test"] })).toThrow();
    expect(() => normalizeOAuthSettings({ ...settings, passwordEnabled: false })).toThrow(/método de acceso/);
  });
});
