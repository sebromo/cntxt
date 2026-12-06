import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { loadOrCreateAuthSecret } from "../src/auth-secret";
import { loadConfig } from "../src/config";

const originalFile = process.env.CNTXT_AUTH_SECRET_FILE;
const originalSecret = process.env.BETTER_AUTH_SECRET;
const originalEnvironment = process.env.NODE_ENV;
const originalDatabaseUrl = process.env.DATABASE_URL;
const originalAuthMode = process.env.AUTH_MODE;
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
  if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = originalDatabaseUrl;
  if (originalAuthMode === undefined) delete process.env.AUTH_MODE;
  else process.env.AUTH_MODE = originalAuthMode;
});

const createSecretFile = (): string => {
  directory = mkdtempSync(join(tmpdir(), "cntxt-secret-test-"));
  chmodSync(directory, 0o700);
  process.env.CNTXT_AUTH_SECRET_FILE = join(directory, "auth", "secret");
  process.env.NODE_ENV = "production";
  return process.env.CNTXT_AUTH_SECRET_FILE;
};

describe("persistent Better Auth secret", () => {
  it("generates and reuses a protected secret when the environment variable is absent", () => {
    const secretPath = createSecretFile();
    delete process.env.BETTER_AUTH_SECRET;

    const first = loadOrCreateAuthSecret();
    const second = loadOrCreateAuthSecret();
    expect(first).toMatch(/^[a-f0-9]{64}$/);
    expect(second).toBe(first);
    expect(readFileSync(secretPath, "utf8").trim()).toBe(first);
    expect(statSync(secretPath).mode & 0o777).toBe(0o600);
    expect(statSync(dirname(secretPath)).mode & 0o777).toBe(0o700);
  });

  it("generates a protected secret when the environment variable is empty", () => {
    createSecretFile();
    process.env.BETTER_AUTH_SECRET = "";

    expect(loadOrCreateAuthSecret()).toMatch(/^[a-f0-9]{64}$/);
  });

  it("persists and uses a valid explicitly supplied secret", () => {
    const secretPath = createSecretFile();
    const configuredSecret = "explicitly-configured-better-auth-secret-with-32-characters";
    process.env.BETTER_AUTH_SECRET = configuredSecret;

    expect(loadOrCreateAuthSecret()).toBe(configuredSecret);
    expect(readFileSync(secretPath, "utf8").trim()).toBe(configuredSecret);
  });

  it("rejects an invalid explicitly supplied secret", () => {
    createSecretFile();
    process.env.BETTER_AUTH_SECRET = "too-short";

    expect(() => loadOrCreateAuthSecret()).toThrow(/BETTER_AUTH_SECRET must contain at least 32 characters/);
  });

  it("keeps the persisted secret across restarts and environment changes", () => {
    const secretPath = createSecretFile();
    const persistedSecret = "legacy-installation-auth-secret-with-at-least-32-characters";
    process.env.BETTER_AUTH_SECRET = persistedSecret;

    expect(loadOrCreateAuthSecret()).toBe(persistedSecret);
    process.env.BETTER_AUTH_SECRET = "a-different-configured-secret-that-must-not-rotate";
    expect(loadOrCreateAuthSecret()).toBe(persistedSecret);
    expect(readFileSync(secretPath, "utf8").trim()).toBe(persistedSecret);

    delete process.env.BETTER_AUTH_SECRET;
    expect(loadOrCreateAuthSecret()).toBe(persistedSecret);
    process.env.BETTER_AUTH_SECRET = "too-short";
    expect(loadOrCreateAuthSecret()).toBe(persistedSecret);
    expect(readFileSync(secretPath, "utf8").trim()).toBe(persistedSecret);
  });

  it("rejects a malformed persisted secret without replacing it", () => {
    const secretPath = createSecretFile();
    mkdirSync(dirname(secretPath), { recursive: true, mode: 0o700 });
    writeFileSync(secretPath, "malformed\n", { mode: 0o600 });

    expect(() => loadOrCreateAuthSecret()).toThrow(
      new RegExp(`persisted Better Auth secret.*${secretPath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}.*at least 32`)
    );
    expect(readFileSync(secretPath, "utf8")).toBe("malformed\n");
  });

  it("uses the same persisted secret for API configuration and administrator bootstrap", () => {
    createSecretFile();
    delete process.env.BETTER_AUTH_SECRET;
    process.env.DATABASE_URL = "postgres://localhost/cntxt";
    process.env.AUTH_MODE = "password";

    const bootstrapSecret = loadOrCreateAuthSecret();
    const apiSecret = loadConfig().auth.secret;

    expect(apiSecret).toBe(bootstrapSecret);
  });

  it("returns one persisted secret to concurrent initializers", async () => {
    const secretPath = createSecretFile();
    delete process.env.BETTER_AUTH_SECRET;
    const loaderPath = join(directory, "typescript-loader.mjs");
    const sourcePath = fileURLToPath(new URL("../src/auth-secret.ts", import.meta.url));
    const typescriptPath = pathToFileURL(
      resolve(dirname(sourcePath), "../../../node_modules/typescript/lib/typescript.js")
    );
    writeFileSync(
      loaderPath,
      `
        import { readFile } from "node:fs/promises";
        import ts from ${JSON.stringify(typescriptPath.href)};
        export async function resolve(specifier, context, nextResolve) {
          if (specifier.startsWith(".") && !/\\.[a-z\\d]+$/i.test(specifier)) {
            try {
              return await nextResolve(specifier + ".ts", context);
            } catch (error) {
              if (error.code !== "ERR_MODULE_NOT_FOUND") throw error;
            }
          }
          return nextResolve(specifier, context);
        }
        export async function load(url, context, nextLoad) {
          if (!url.endsWith(".ts")) return nextLoad(url, context);
          const source = await readFile(new URL(url), "utf8");
          const output = ts.transpileModule(source, {
            compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
          }).outputText;
          return { format: "module", source: output, shortCircuit: true };
        }
      `,
      { mode: 0o600 }
    );
    const workerScript = `import { loadOrCreateAuthSecret } from ${JSON.stringify(pathToFileURL(sourcePath).href)}; process.stdout.write(loadOrCreateAuthSecret());`;
    const runInitializer = (): Promise<string> =>
      new Promise((resolveWorker, rejectWorker) => {
        const worker = spawn(
          process.execPath,
          ["--no-warnings", "--experimental-loader", loaderPath, "--input-type=module", "-e", workerScript],
          {
            env: {
              CNTXT_AUTH_SECRET_FILE: secretPath,
              BETTER_AUTH_SECRET: "",
              NODE_ENV: "production"
            },
            stdio: ["ignore", "pipe", "pipe"]
          }
        );
        let output = "";
        let errorOutput = "";
        worker.stdout.setEncoding("utf8").on("data", (chunk: string) => {
          output += chunk;
        });
        worker.stderr.setEncoding("utf8").on("data", (chunk: string) => {
          errorOutput += chunk;
        });
        worker.once("error", rejectWorker);
        worker.once("close", (code) => {
          if (code === 0) resolveWorker(output);
          else rejectWorker(new Error(`Secret initializer exited with code ${code}: ${errorOutput}`));
        });
      });
    const secrets = await Promise.all(Array.from({ length: 2 }, runInitializer));

    expect(new Set(secrets).size).toBe(1);
    expect(secrets[0]).toMatch(/^[a-f0-9]{64}$/);
    expect(readFileSync(secretPath, "utf8").trim()).toBe(secrets[0]);
  }, 20_000);
});
