import { describe, expect, it } from "vitest";
import { decryptOAuthSecret, encryptOAuthSecret, normalizeOAuthSettings } from "../src/oauth-settings";

const key = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

describe("OAuth settings security", () => {
  it("encrypts Google secrets with authenticated encryption and rejects a wrong key", () => {
    const encrypted = encryptOAuthSecret("google-client-secret", key);
    expect(encrypted).not.toContain("google-client-secret");
    expect(decryptOAuthSecret(encrypted, key)).toBe("google-client-secret");
    expect(() => decryptOAuthSecret(encrypted, `${key.slice(0, -1)}0`)).toThrow();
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
