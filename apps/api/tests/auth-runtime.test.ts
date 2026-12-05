import { afterEach, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { AuthRuntime } from "../src/auth-runtime";
import type { AuthConfig } from "../src/auth";

const config = (overrides: Partial<AuthConfig> = {}): AuthConfig => ({
  mode: "password",
  baseURL: "http://localhost:3000",
  secret: "cntxt-auth-runtime-test-secret-with-more-than-32-characters",
  allowedOrigins: ["http://localhost:5173"],
  allowedDomain: "example.test",
  allowPasswordSignUp: false,
  ...overrides
});

const pools: Pool[] = [];

afterEach(async () => {
  await Promise.all(pools.splice(0).map((pool) => pool.end()));
});

describe("AuthRuntime", () => {
  it("atomically activates a new version without replacing the shared pool", () => {
    const pool = new Pool({ connectionString: "postgres://localhost/cntxt_test" });
    pools.push(pool);
    const runtime = new AuthRuntime(pool, config());
    const previous = runtime.snapshot();

    const next = runtime.activate(
      config({
        baseURL: "https://cntxt.example.test",
        allowedOrigins: ["https://web.example.test"],
        allowedDomain: "example.test, partner.test"
      })
    );

    expect(next.version).toBe(previous.version + 1);
    expect(next.auth).not.toBe(previous.auth);
    expect(next.allowedDomains).toEqual(["example.test", "partner.test"]);
    expect(next.allowedOrigins).toEqual(["https://web.example.test"]);
    expect(runtime.snapshot()).toBe(next);
    expect(previous.allowedDomains).toEqual(["example.test"]);
    expect(next).not.toHaveProperty("secret");
    expect(next).not.toHaveProperty("googleClientSecret");
  });

  it("retains the active version if the next config is rejected", () => {
    const pool = new Pool({ connectionString: "postgres://localhost/cntxt_test" });
    pools.push(pool);
    const runtime = new AuthRuntime(pool, config());
    const active = runtime.snapshot();

    expect(() => runtime.activate(config({ baseURL: "not-a-url" }))).toThrow();
    expect(runtime.snapshot()).toBe(active);
  });
});
