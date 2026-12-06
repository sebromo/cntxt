import { afterEach, describe, expect, it, vi } from "vitest";
import type { Pool } from "pg";

vi.mock("../src/auth", () => ({
  createAuth: vi.fn(() => ({}))
}));

import { AuthRuntime } from "../src/auth-runtime";
import { OAuthSettingsStore } from "../src/oauth-settings-store";
import { decryptOAuthSecret } from "../src/oauth-settings";
import type { AuthConfig } from "../src/auth";

interface StoredRow {
  auth_base_url: string;
  allowed_origins: string[];
  allowed_domains: string[];
  password_enabled: boolean;
  google_client_id: string;
  google_client_secret_ciphertext: string | null;
  settings_version: number;
  updated_by: string;
  updated_at: Date;
}

const baseConfig: AuthConfig = {
  mode: "password",
  baseURL: "http://localhost:3000",
  secret: "cntxt-settings-store-test-secret-with-more-than-32-characters",
  allowedOrigins: ["http://localhost:5173"],
  allowedDomain: "example.test",
  allowPasswordSignUp: false
};

const createFakePool = () => {
  let row: StoredRow | undefined;
  const statements: Array<{ text: string; values: unknown[] }> = [];
  const query = async (text: string, values: unknown[] = []) => {
    statements.push({ text, values });
    if (text.includes("FROM cntxt.installation_auth_settings")) {
      return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
    }
    if (text.includes("INSERT INTO cntxt.installation_auth_settings")) {
      row = {
        auth_base_url: String(values[0]),
        allowed_origins: values[1] as string[],
        allowed_domains: values[2] as string[],
        password_enabled: values[3] as boolean,
        google_client_id: String(values[4]),
        google_client_secret_ciphertext: values[5] as string | null,
        settings_version: 1,
        updated_by: "system-bootstrap",
        updated_at: new Date()
      };
      return { rows: [], rowCount: 1 };
    }
    if (text.includes("UPDATE cntxt.installation_auth_settings")) {
      if (!row) return { rows: [], rowCount: 0 };
      row = {
        auth_base_url: String(values[0]),
        allowed_origins: values[1] as string[],
        allowed_domains: values[2] as string[],
        password_enabled: values[3] as boolean,
        google_client_id: String(values[4]),
        google_client_secret_ciphertext: values[5] as string | null,
        settings_version: row.settings_version + 1,
        updated_by: String(values[6]),
        updated_at: new Date()
      };
      return { rows: [{ ...row }], rowCount: 1 };
    }
    return { rows: [], rowCount: 1 };
  };
  const client = { query, release: vi.fn() };
  const pool = {
    connect: vi.fn(async () => client),
    query
  } as unknown as Pool;
  return { pool, statements, getRow: () => row };
};

const pools: Pool[] = [];

afterEach(() => vi.clearAllMocks());

describe("OAuthSettingsStore", () => {
  it("initializes safely with password access and no Google domain policy", async () => {
    const fake = createFakePool();
    pools.push(fake.pool);
    const configWithoutDomains = { ...baseConfig, allowedDomain: "" };
    const runtime = new AuthRuntime(fake.pool, configWithoutDomains);
    const store = new OAuthSettingsStore(fake.pool, runtime, configWithoutDomains);
    await store.initialize();

    expect(await store.read()).toMatchObject({
      allowedDomains: [],
      passwordEnabled: true,
      googleConfigured: false
    });
    expect(runtime.snapshot()).toMatchObject({
      allowedDomains: [],
      passwordEnabled: true,
      googleEnabled: false
    });
  });

  it("persists only ciphertext and activates new domains without restarting", async () => {
    const fake = createFakePool();
    pools.push(fake.pool);
    const runtime = new AuthRuntime(fake.pool, baseConfig);
    const store = new OAuthSettingsStore(fake.pool, runtime, baseConfig);
    await store.initialize();

    const saved = await store.update(
      {
        authBaseURL: "https://auth.example.test",
        allowedOrigins: ["https://web.example.test"],
        allowedDomains: ["example.test", "partner.test"],
        passwordEnabled: true,
        googleClientId: "google-client-id",
        googleClientSecret: "google-client-secret"
      },
      "admin-user-1"
    );

    expect(saved.googleConfigured).toBe(true);
    expect(saved.allowedDomains).toEqual(["example.test", "partner.test"]);
    expect(saved.redirectUri).toBe("https://auth.example.test/api/auth/callback/google");
    expect(saved).not.toHaveProperty("googleClientSecret");
    expect(saved).not.toHaveProperty("google_client_secret_ciphertext");
    expect(fake.getRow()?.google_client_secret_ciphertext).not.toContain("google-client-secret");
    expect(runtime.snapshot().version).toBe(3);
    expect(runtime.snapshot().googleEnabled).toBe(true);
    expect(runtime.snapshot().allowedDomains).toEqual(["example.test", "partner.test"]);
    const audit = fake.statements.find((statement) =>
      statement.text.includes("INSERT INTO cntxt.academic_admin_audit")
    );
    expect(audit?.values).not.toContain("google-client-secret");
  });

  it("preserves the write-only secret when unchanged and retains runtime on invalid input", async () => {
    const fake = createFakePool();
    pools.push(fake.pool);
    const runtime = new AuthRuntime(fake.pool, baseConfig);
    const store = new OAuthSettingsStore(fake.pool, runtime, baseConfig);
    await store.initialize();
    await store.update(
      {
        authBaseURL: "http://localhost:3000",
        allowedOrigins: ["http://localhost:5173"],
        allowedDomains: ["example.test"],
        passwordEnabled: true,
        googleClientId: "google-client-id",
        googleClientSecret: "google-client-secret"
      },
      "admin-user-1"
    );
    const encrypted = fake.getRow()?.google_client_secret_ciphertext;

    await store.update(
      {
        authBaseURL: "http://localhost:3000",
        allowedOrigins: ["http://localhost:5173"],
        allowedDomains: ["partner.test"],
        passwordEnabled: true,
        googleClientId: "google-client-id"
      },
      "admin-user-1"
    );
    const active = runtime.snapshot();
    await expect(
      store.update(
        {
          authBaseURL: "http://localhost:3000",
          allowedOrigins: ["http://localhost:5173"],
          allowedDomains: [],
          passwordEnabled: true,
          googleClientId: "google-client-id"
        },
        "admin-user-1"
      )
    ).rejects.toThrow();

    const migratedCiphertext = fake.getRow()?.google_client_secret_ciphertext;
    expect(migratedCiphertext).not.toBe(encrypted);
    expect(migratedCiphertext ? decryptOAuthSecret(migratedCiphertext, baseConfig.secret) : null).toBe(
      "google-client-secret"
    );
    expect(runtime.snapshot()).toBe(active);
  });
});
