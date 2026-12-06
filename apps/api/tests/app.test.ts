import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { vi } from "vitest";
import pino from "pino";
import { Pool } from "pg";
import { testUtils, type TestHelpers } from "better-auth/plugins";
import { createApp } from "../src/app";
import { createAuth } from "../src/auth";
import { assertDedicatedDatabaseUrl } from "../src/database-safety";
import { fixturePassword, fixtureTeachers } from "../src/test-database";
import type { BackendEnv } from "@cntxt/backend";

vi.mock("@cntxt/backend/db/migrations", () => ({
  applyMigrations: vi.fn()
}));

const databaseUrl = process.env.AUTH_TEST_DATABASE_URL;
if (databaseUrl) {
  assertDedicatedDatabaseUrl(databaseUrl, "test", [process.env.DATABASE_URL]);
}

describe.skipIf(!databaseUrl)("Better Auth Express sessions", () => {
  if (!databaseUrl) return;

  const pool = new Pool({ connectionString: databaseUrl, application_name: "cntxt-auth-tests" });
  const allowedOrigin = "http://localhost:5173";
  const periodId = process.env.AUTH_TEST_PERIOD_ID ?? "CNTXT-TEST-2026";
  const operationalPeriodId = process.env.AUTH_TEST_OPERATIONAL_PERIOD_ID ?? periodId;
  const auth = createAuth(
    pool,
    {
      mode: "password",
      baseURL: "http://localhost:3000",
      secret: "cntxt-auth-test-secret-with-more-than-32-characters",
      allowedOrigins: [allowedOrigin],
      allowedDomain: "example.test",
      allowPasswordSignUp: false
    },
    [testUtils()]
  );
  const test = auth.$context as unknown as Promise<{ test: TestHelpers }>;
  const authEnv = {
    PG_POOL: pool,
    ALLOWED_ORIGIN: allowedOrigin,
    GOOGLE_ALLOWED_DOMAIN: "example.test",
    PERIODO_MATRICULAS: periodId,
    PERIODO_OPERATIVO: operationalPeriodId
  } as BackendEnv;
  let server: ReturnType<ReturnType<typeof createApp>["listen"]>;
  let baseUrl: string;
  let userId: string;

  beforeAll(async () => {
    const context = await auth.$context;
    userId = crypto.randomUUID();
    await context.adapter.create({
      model: "user",
      data: {
        id: userId,
        name: "CNTXT Auth Test",
        email: `auth-test-${userId}@example.test`,
        emailVerified: true,
        image: null,
        createdAt: new Date(),
        updatedAt: new Date()
      },
      forceAllowId: true
    });
    const app = createApp(authEnv, pino({ level: "silent" }), auth);
    server = app.listen(0);
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected a TCP server address.");
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  it("uses a DML-only database role without access to the migration ledger", async () => {
    const result = await pool.query<{
      is_superuser: boolean;
      can_create_database: boolean;
      can_create_roles: boolean;
      can_connect: boolean;
      can_create_in_database: boolean;
      can_create_temporary_objects: boolean;
      can_create_schema: boolean;
      can_read_projects: boolean;
      can_read_migration_ledger: boolean;
    }>(`
      SELECT
        role.rolsuper AS is_superuser,
        role.rolcreatedb AS can_create_database,
        role.rolcreaterole AS can_create_roles,
        has_database_privilege(current_user, current_database(), 'CONNECT') AS can_connect,
        has_database_privilege(current_user, current_database(), 'CREATE') AS can_create_in_database,
        has_database_privilege(current_user, current_database(), 'TEMPORARY') AS can_create_temporary_objects,
        has_schema_privilege(current_user, 'cntxt', 'CREATE') AS can_create_schema,
        has_table_privilege(current_user, 'cntxt.project_drafts', 'SELECT') AS can_read_projects,
        has_table_privilege(current_user, 'cntxt.schema_migrations', 'SELECT') AS can_read_migration_ledger
      FROM pg_roles AS role
      WHERE role.rolname = current_user
    `);
    expect(result.rows[0]).toMatchObject({
      is_superuser: false,
      can_create_database: false,
      can_create_roles: false,
      can_connect: true,
      can_create_in_database: false,
      can_create_temporary_objects: false,
      can_create_schema: false,
      can_read_projects: true,
      can_read_migration_ledger: false
    });
    await expect(pool.query("CREATE TABLE cntxt.runtime_ddl_probe (id integer)")).rejects.toMatchObject({
      code: "42501"
    });
  });

  afterAll(async () => {
    if (server)
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    if (userId) await (await auth.$context).internalAdapter.deleteUser(userId);
    await pool.end();
  });

  it("authenticates cookie sessions and rejects expired or signed-out sessions", async () => {
    const context = await test;
    const validLogin = await context.test.login({ userId });
    const activeHeaders = new Headers(validLogin.headers);
    activeHeaders.set("origin", allowedOrigin);
    const activeResponse = await fetch(`${baseUrl}/api/admin/access`, { headers: activeHeaders });
    expect(activeResponse.status).toBe(200);
    await expect(activeResponse.json()).resolves.toMatchObject({
      isAdmin: false,
      roles: [],
      permissions: []
    });

    await fetch(`${baseUrl}/api/auth/sign-out`, {
      method: "POST",
      headers: activeHeaders
    });
    const signedOutResponse = await fetch(`${baseUrl}/api/admin/access`, { headers: activeHeaders });
    expect(signedOutResponse.status).toBe(401);

    const expiredLogin = await context.test.login({ userId });
    await (
      await auth.$context
    ).internalAdapter.updateSession(expiredLogin.token, {
      expiresAt: new Date(Date.now() - 60_000)
    });
    const expiredHeaders = new Headers(expiredLogin.headers);
    expiredHeaders.set("origin", allowedOrigin);
    const expiredResponse = await fetch(`${baseUrl}/api/admin/access`, { headers: expiredHeaders });
    expect(expiredResponse.status).toBe(401);
  });

  it("signs in fixture teachers and enforces group and project ownership", async () => {
    const teacher = fixtureTeachers[0];
    if (!teacher) throw new Error("Expected the first synthetic teacher fixture.");
    const signInResponse = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { origin: allowedOrigin, "content-type": "application/json" },
      body: JSON.stringify({ email: teacher.email, password: fixturePassword })
    });
    expect(signInResponse.status).toBe(200);
    const cookieHeader = signInResponse.headers.get("set-cookie");
    expect(cookieHeader).toContain("session_token=");
    const cookie = cookieHeader?.split(";")[0] ?? "";
    const headers = new Headers({ origin: allowedOrigin, cookie });

    const contextResponse = await fetch(`${baseUrl}/api/contexto`, { headers });
    expect(contextResponse.status).toBe(200);
    await expect(contextResponse.json()).resolves.toMatchObject({
      grupos: [{ idGrupo: teacher.groupId, codigoCurso: teacher.courseCode }]
    });

    const ownStudents = await fetch(`${baseUrl}/api/grupos/${teacher.groupId}/estudiantes`, { headers });
    expect(ownStudents.status).toBe(200);
    await expect(ownStudents.json()).resolves.toMatchObject({ estudiantes: [{ identificacion: teacher.studentId }] });

    const otherTeacher = fixtureTeachers[1];
    if (!otherTeacher) throw new Error("Expected the second synthetic teacher fixture.");
    expect((await fetch(`${baseUrl}/api/grupos/${otherTeacher.groupId}/estudiantes`, { headers })).status).toBe(403);
    expect((await fetch(`${baseUrl}/api/grupos/${otherTeacher.groupId}/proyecto`, { headers })).status).toBe(403);

    const ownProject = await fetch(`${baseUrl}/api/grupos/${teacher.groupId}/proyecto`, { headers });
    expect(ownProject.status).toBe(200);
    await expect(ownProject.json()).resolves.toMatchObject({ proyecto: { idProyectoAula: teacher.projectId } });

    const sharedCurriculum = await fetch(`${baseUrl}/api/curriculos/${otherTeacher.courseCode}`, { headers });
    expect(sharedCurriculum.status).toBe(200);
    await expect(sharedCurriculum.json()).resolves.toMatchObject({ codigoCurso: otherTeacher.courseCode });

    const sharedCourses = await fetch(`${baseUrl}/api/cursos/integracion?q=CNTXT`, { headers });
    expect(sharedCourses.status).toBe(200);
    await expect(sharedCourses.json()).resolves.toMatchObject({
      cursos: expect.arrayContaining([
        expect.objectContaining({ idGrupo: teacher.groupId }),
        expect.objectContaining({ idGrupo: otherTeacher.groupId })
      ])
    });

    const signUpResponse = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { origin: allowedOrigin, "content-type": "application/json" },
      body: JSON.stringify({ name: "Unauthorized", email: "outsider@example.test", password: fixturePassword })
    });
    expect(signUpResponse.status).not.toBe(200);
  });
});
const env = { ALLOWED_ORIGIN: "https://cntxt.example" } as BackendEnv;
const servers: Array<ReturnType<ReturnType<typeof createApp>["listen"]>> = [];

const startServer = async (auth?: Parameters<typeof createApp>[2], oauthSettings?: Parameters<typeof createApp>[3]) => {
  const server = createApp(env, pino({ level: "silent" }), auth, oauthSettings).listen(0);
  servers.push(server);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected a TCP server address.");
  return `http://127.0.0.1:${address.port}`;
};

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        })
    )
  );
});

describe("Express API adapter", () => {
  it("preserves configured CORS preflight behavior", async () => {
    const baseUrl = await startServer();
    const response = await fetch(`${baseUrl}/api/contexto`, {
      method: "OPTIONS",
      headers: { origin: "https://cntxt.example" }
    });

    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe("https://cntxt.example");
    expect(response.headers.get("access-control-allow-credentials")).toBe("true");
    expect(response.headers.get("access-control-allow-methods")).toContain("DELETE");
  });

  it("preserves authentication requirements for API routes", async () => {
    const baseUrl = await startServer();
    const response = await fetch(`${baseUrl}/api/contexto`, {
      headers: { origin: "https://cntxt.example" }
    });

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "AUTH_REQUIRED" } });
  });

  it("rejects unapproved browser origins", async () => {
    const baseUrl = await startServer();
    const response = await fetch(`${baseUrl}/api/contexto`, {
      headers: { origin: "https://untrusted.example" }
    });

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "ORIGIN_NOT_ALLOWED" } });
  });

  it("reports login methods from the active snapshot on every request", async () => {
    let activeSnapshot = {
      auth: {} as ReturnType<typeof createAuth>,
      allowedDomains: ["example.test"],
      allowedOrigins: [env.ALLOWED_ORIGIN],
      passwordEnabled: true,
      googleEnabled: false
    };
    const authRuntime = { snapshot: () => activeSnapshot };
    const baseUrl = await startServer(authRuntime);

    const before = await fetch(`${baseUrl}/api/auth/options`, { headers: { origin: env.ALLOWED_ORIGIN } });
    await expect(before.json()).resolves.toEqual({
      passwordEnabled: true,
      googleEnabled: false,
      googleDomains: []
    });

    activeSnapshot = { ...activeSnapshot, passwordEnabled: false, googleEnabled: true };
    const after = await fetch(`${baseUrl}/api/auth/options`, { headers: { origin: env.ALLOWED_ORIGIN } });
    await expect(after.json()).resolves.toEqual({
      passwordEnabled: false,
      googleEnabled: true,
      googleDomains: ["example.test"]
    });

    activeSnapshot = { ...activeSnapshot, allowedDomains: [] };
    const unavailable = await fetch(`${baseUrl}/api/auth/options`, { headers: { origin: env.ALLOWED_ORIGIN } });
    await expect(unavailable.json()).resolves.toEqual({
      passwordEnabled: false,
      googleEnabled: false,
      googleDomains: []
    });
  });

  it("requires a verified session before reading administrative auth settings", async () => {
    const getSession = vi.fn().mockResolvedValue(null);
    const authRuntime = {
      snapshot: () => ({
        auth: { api: { getSession } } as unknown as ReturnType<typeof createAuth>,
        allowedDomains: ["example.test"],
        allowedOrigins: [env.ALLOWED_ORIGIN],
        passwordEnabled: true,
        googleEnabled: false
      })
    };
    const settingsMock = { read: vi.fn(), update: vi.fn() };
    const oauthSettings = settingsMock as unknown as Parameters<typeof createApp>[3];
    const baseUrl = await startServer(authRuntime, oauthSettings);
    const response = await fetch(`${baseUrl}/api/admin/auth-settings`, {
      headers: { origin: env.ALLOWED_ORIGIN }
    });

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "AUTH_REQUIRED" } });
    expect(settingsMock.read).not.toHaveBeenCalled();
  });
});
