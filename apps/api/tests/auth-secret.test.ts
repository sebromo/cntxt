import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadOrCreateAuthSecret } from "../src/auth-secret";

const originalFile = process.env.CNTXT_AUTH_SECRET_FILE;
const originalSecret = process.env.BETTER_AUTH_SECRET;
const originalEnvironment = process.env.NODE_ENV;
let directory = "";

afterEach(() => {
  if (directory) rmSync(directory, { recursive: true, force: true });
  directory = "";
  if (originalFile === undefined) delete process.env.CNTXT_AUTH_SECRET_FILE;
  else process.env.CNTXT_AUTH_SECRET_FILE = originalFile;
  if (originalSecret === undefined) delete process.env.BETTER_AUTH_SECRET;
  else process.env.BETTER_AUTH_SECRET = originalSecret;
  if (originalEnvironment === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalEnvironment;
});

describe("persistent Better Auth secret", () => {
  it("generates a protected secret once and reuses it on subsequent starts", () => {
    directory = mkdtempSync(join(tmpdir(), "cntxt-secret-test-"));
    chmodSync(directory, 0o700);
    const secretPath = join(directory, "auth", "secret");
    process.env.CNTXT_AUTH_SECRET_FILE = secretPath;
    delete process.env.BETTER_AUTH_SECRET;
    process.env.NODE_ENV = "production";

    const first = loadOrCreateAuthSecret();
    const second = loadOrCreateAuthSecret();
    expect(first).toMatch(/^[a-f0-9]{64}$/);
    expect(second).toBe(first);
    expect(readFileSync(secretPath, "utf8").trim()).toBe(first);
    expect(statSync(secretPath).mode & 0o777).toBe(0o600);
  });

  it("persists an existing installation secret without rotating it", () => {
    directory = mkdtempSync(join(tmpdir(), "cntxt-secret-test-"));
    chmodSync(directory, 0o700);
    const secretPath = join(directory, "auth", "secret");
    const existingSecret = "legacy-installation-auth-secret-with-at-least-32-characters";
    process.env.CNTXT_AUTH_SECRET_FILE = secretPath;
    process.env.BETTER_AUTH_SECRET = existingSecret;
    process.env.NODE_ENV = "production";

    expect(loadOrCreateAuthSecret()).toBe(existingSecret);
    process.env.BETTER_AUTH_SECRET = "a-different-configured-secret-that-must-not-rotate";
    expect(loadOrCreateAuthSecret()).toBe(existingSecret);
  });
});
