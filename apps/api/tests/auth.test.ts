import { afterEach, describe, expect, it, vi } from "vitest";
import { googleHostedDomainHint, isAllowedGoogleIdentity, LOCAL_AUTH_DEFAULTS } from "../src/auth";
import { loadConfig } from "../src/config";
import { assertDedicatedDatabaseUrl, isLoopbackPostgresUrl } from "../src/database-safety";

afterEach(() => vi.unstubAllEnvs());

const stubPasswordEnvironment = (): void => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("AUTH_MODE", "password");
  vi.stubEnv("DATABASE_URL", "postgres://localhost/cntxt");
  vi.stubEnv("AUTH_TEST_DATABASE_URL", "");
  vi.stubEnv("GOOGLE_CLIENT_ID", "");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "");
  vi.stubEnv("GOOGLE_ALLOWED_DOMAIN", "example.test");
  vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
  vi.stubEnv("BETTER_AUTH_SECRET", "cntxt-local-auth-secret-with-more-than-32-characters");
};

describe("Google identity policy", () => {
  it("uses hosted-domain hints for a single configured domain except consumer Gmail", () => {
    expect(googleHostedDomainHint(["example.test"])).toBe("example.test");
    expect(googleHostedDomainHint(["gmail.com"])).toBeUndefined();
    expect(googleHostedDomainHint(["googlemail.com"])).toBeUndefined();
    expect(googleHostedDomainHint(["gmail.com", "example.test"])).toBeUndefined();
  });

  it("allows verified addresses from the exact institutional domain", () => {
    expect(
      isAllowedGoogleIdentity(
        {
          email: "Teacher@Example.test",
          emailVerified: true
        },
        "example.test"
      )
    ).toBe(true);
  });

  it("rejects unverified addresses and domain lookalikes", () => {
    expect(
      isAllowedGoogleIdentity(
        {
          email: "teacher@example.test",
          emailVerified: false
        },
        "example.test"
      )
    ).toBe(false);
    expect(
      isAllowedGoogleIdentity(
        {
          email: "teacher@sub.example.test",
          emailVerified: true
        },
        "example.test"
      )
    ).toBe(false);
    expect(
      isAllowedGoogleIdentity(
        {
          email: "teacher@example.test.attacker.example",
          emailVerified: true
        },
        "example.test"
      )
    ).toBe(false);
  });

  it("allows exact matches from multiple configured domains", () => {
    const allowedDomains = "example.test, partner.edu";
    expect(
      isAllowedGoogleIdentity(
        {
          email: "teacher@example.test",
          emailVerified: true
        },
        allowedDomains
      )
    ).toBe(true);
    expect(
      isAllowedGoogleIdentity(
        {
          email: "teacher@PARTNER.edu",
          emailVerified: true
        },
        allowedDomains
      )
    ).toBe(true);
    expect(
      isAllowedGoogleIdentity(
        {
          email: "teacher@sub.example.edu",
          emailVerified: true
        },
        allowedDomains
      )
    ).toBe(false);
    expect(
      isAllowedGoogleIdentity(
        {
          email: "teacher@example.edu.attacker.test",
          emailVerified: true
        },
        allowedDomains
      )
    ).toBe(false);
  });
});

describe("authentication mode policy", () => {
  it("limits local integration testing to loopback PostgreSQL hosts", () => {
    expect(isLoopbackPostgresUrl("postgres://cntxt@localhost:5432/cntxt")).toBe(true);
    expect(isLoopbackPostgresUrl("postgres://cntxt@127.0.0.1:5432/cntxt")).toBe(true);
    expect(isLoopbackPostgresUrl("postgres://cntxt@[::1]:5432/cntxt")).toBe(true);
    expect(isLoopbackPostgresUrl("postgres://cntxt@db.example.test:5432/cntxt")).toBe(false);
    expect(isLoopbackPostgresUrl("https://localhost/cntxt")).toBe(false);
    expect(isLoopbackPostgresUrl(undefined)).toBe(false);
  });

  it("requires a separate test database", () => {
    expect(() => assertDedicatedDatabaseUrl("postgres://localhost/cntxt_test", "test")).not.toThrow();
    expect(() => assertDedicatedDatabaseUrl("postgres://localhost/cntxt", "test")).toThrow(/suffix/);
    expect(() =>
      assertDedicatedDatabaseUrl("postgres://localhost/cntxt_test", "test", [
        "postgres://other-user@localhost:5432/cntxt_test"
      ])
    ).toThrow(/separate/);
  });

  it("loads password auth on the application database without Google credentials", () => {
    stubPasswordEnvironment();
    const config = loadConfig();
    expect(config.auth.mode).toBe("password");
    expect(config.auth.googleClientSecret).toBeUndefined();
    expect(config.env.DATABASE_URL).toBe("postgres://localhost/cntxt");
  });

  it("derives authentication URL and trusted browser origin from PUBLIC_URL", () => {
    stubPasswordEnvironment();
    vi.stubEnv("PUBLIC_URL", "https://cntxt.example.test");
    vi.stubEnv("BETTER_AUTH_URL", "https://legacy-auth.example.test");
    vi.stubEnv("ALLOWED_ORIGIN", "https://legacy-web.example.test");

    const config = loadConfig();

    expect(config.auth.baseURL).toBe("https://cntxt.example.test");
    expect(config.auth.allowedOrigins).toEqual(["https://cntxt.example.test"]);
    expect(config.env.ALLOWED_ORIGIN).toBe("https://cntxt.example.test");
  });

  it("rejects an invalid canonical public URL", () => {
    stubPasswordEnvironment();
    vi.stubEnv("PUBLIC_URL", "http://cntxt.example.test");
    expect(() => loadConfig()).toThrow(/PUBLIC_URL/);
  });

  it("uses local Better Auth defaults only in development", () => {
    stubPasswordEnvironment();
    vi.stubEnv("BETTER_AUTH_URL", "");
    vi.stubEnv("BETTER_AUTH_SECRET", "");
    expect(loadConfig().auth).toMatchObject(LOCAL_AUTH_DEFAULTS);
  });

  it("allows provisioned password auth in production without Google credentials", () => {
    stubPasswordEnvironment();
    vi.stubEnv("NODE_ENV", "production");
    expect(loadConfig().auth.mode).toBe("password");
  });

  it("requires an explicit Better Auth secret in production", () => {
    stubPasswordEnvironment();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("BETTER_AUTH_SECRET", "");
    expect(() => loadConfig()).toThrow(/BETTER_AUTH_SECRET/);
  });

  it("uses a provisional URL when the canonical URL is already persisted", () => {
    stubPasswordEnvironment();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("BETTER_AUTH_URL", "");
    expect(loadConfig().auth.baseURL).toBe(LOCAL_AUTH_DEFAULTS.baseURL);
  });

  it("uses password auth as a bootstrap runtime when Google settings are persisted elsewhere", () => {
    stubPasswordEnvironment();
    vi.stubEnv("AUTH_MODE", "both");
    expect(loadConfig().auth.mode).toBe("password");
  });

  it("loads multiple bootstrap domains without requiring them after settings are persisted", () => {
    stubPasswordEnvironment();
    vi.stubEnv("GOOGLE_ALLOWED_DOMAINS", "example.edu, partner.test");
    const config = loadConfig();
    expect(config.env.GOOGLE_ALLOWED_DOMAINS).toEqual(["example.edu", "partner.test"]);
    expect(config.auth.allowedDomain).toBe("example.edu,partner.test");
  });
});
