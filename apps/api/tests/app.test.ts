import { afterAll, afterEach, beforeAll, describe, expect, expectTypeOf, it } from "vitest";
import { vi } from "vitest";
import pino from "pino";
import { Pool } from "pg";
import { testUtils, type TestHelpers } from "better-auth/plugins";
import { createApp, type AppDependencies } from "../src/app";
import { createTestAppDependencies, type TestAppDependencyOverrides } from "./app-dependencies";
import { AccessControlService } from "@cntxt/backend/access-control";
import { AcademicDataService } from "@cntxt/backend/academic-data";
import { OAuthSettingsService, type OAuthSettingsRepository } from "@cntxt/backend/oauth-settings";
import { ProjectService } from "@cntxt/backend/projects";
import { ServerAdministrationService, type ServerSettingsRepository } from "@cntxt/backend/server-administration";
import { TeamEvaluationService } from "@cntxt/backend/team-evaluation";
import {
  PostgresProjectRepository,
  PostgresAccessControlRepository,
  PostgresAcademicCatalogRepository,
  PostgresAcademicGroupRepository,
  PostgresCurriculumRepository,
  PostgresIntegrationCourseRepository,
  PostgresTeamEvaluationRepository
} from "@cntxt/backend/composition";
import { createAuth } from "../src/auth";
import { assertDedicatedDatabaseUrl } from "../src/database-safety";
import { fixturePassword, fixtureTeachers } from "../src/test-database";
import type { BackendEnv } from "@cntxt/backend";
import type { ProyectoPayload, ServerDiagnostics } from "@cntxt/shared";

vi.mock("@cntxt/backend", () => ({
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
  let maintenanceEnabled = false;
  const configureStudentActor = async (studentId: string): Promise<{ hadRole: boolean; previousEmail: string }> => {
    const [accountResult, studentResult, roleResult] = await Promise.all([
      pool.query<{ email: string }>('SELECT email FROM cntxt."user" WHERE id = $1', [userId]),
      pool.query<{ student_email_institutional: string }>(
        "SELECT student_email_institutional FROM cntxt.students WHERE student_id = $1",
        [studentId]
      ),
      pool.query("SELECT 1 FROM cntxt.site_user_roles WHERE auth_user_id = $1 AND role_code = 'student'", [userId])
    ]);
    const account = accountResult.rows[0];
    const student = studentResult.rows[0];
    if (!account || !student) throw new Error("Expected the synthetic student account and academic record.");
    await pool.query("UPDATE cntxt.students SET student_email_institutional = $2 WHERE student_id = $1", [
      studentId,
      account.email
    ]);
    await pool.query(
      `INSERT INTO cntxt.site_user_roles (auth_user_id, role_code, granted_by)
       VALUES ($1, 'student', $1) ON CONFLICT (auth_user_id, role_code) DO NOTHING`,
      [userId]
    );
    return { hadRole: roleResult.rowCount !== 0, previousEmail: student.student_email_institutional };
  };
  const restoreStudentActor = async (
    studentId: string,
    actor: { hadRole: boolean; previousEmail: string }
  ): Promise<void> => {
    await pool.query("UPDATE cntxt.students SET student_email_institutional = $2 WHERE student_id = $1", [
      studentId,
      actor.previousEmail
    ]);
    if (!actor.hadRole) {
      await pool.query("DELETE FROM cntxt.site_user_roles WHERE auth_user_id = $1 AND role_code = 'student'", [userId]);
    }
  };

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
    const accessControl = new AccessControlService(new PostgresAccessControlRepository(authEnv));
    const oauthSettings = new OAuthSettingsService(
      { read: vi.fn(), update: vi.fn() } as unknown as OAuthSettingsRepository,
      accessControl
    );
    const serverSettingsRepository = {
      initialize: vi.fn(),
      read: vi.fn(async () => ({})),
      maintenanceStatus: async () => ({
        enabled: maintenanceEnabled,
        message: "Mantenimiento de prueba."
      }),
      updateGeneral: vi.fn(),
      updateSessions: vi.fn(),
      updateMaintenance: vi.fn(),
      cleanupExpiredSessions: vi.fn(async () => 0),
      recordTemporaryUploadCleanup: vi.fn(async () => undefined)
    } as unknown as ServerSettingsRepository;
    const serverSettings = new ServerAdministrationService(
      serverSettingsRepository,
      accessControl,
      { updateSessionOptions: vi.fn() },
      { cleanup: async () => 0 },
      {
        read: async (): Promise<ServerDiagnostics> => ({
          applicationVersion: "0.1.0",
          nodeVersion: "v26.0.0",
          environment: "test",
          uptimeSeconds: 0,
          database: {
            available: true,
            migrationVersion: 1,
            migrationCount: 1,
            pool: { total: 1, idle: 1, waiting: 0 }
          },
          storage: { temporary: true, branding: true },
          trustProxy: "loopback",
          paths: { application: "/app", temporary: "/tmp", branding: "/branding" }
        })
      }
    );
    const projectRepository = new PostgresProjectRepository(authEnv);
    const projectService = new ProjectService(projectRepository, accessControl);
    const academicGroups = new PostgresAcademicGroupRepository(authEnv);
    const academicData = new AcademicDataService(
      new PostgresAcademicCatalogRepository(authEnv),
      academicGroups,
      new PostgresCurriculumRepository(authEnv),
      new PostgresIntegrationCourseRepository(authEnv),
      accessControl,
      periodId
    );
    const teamEvaluationService = new TeamEvaluationService(
      new PostgresTeamEvaluationRepository(authEnv),
      academicGroups,
      accessControl,
      periodId
    );
    const app = createApp(
      createTestAppDependencies({
        env: authEnv,
        logger: pino({ level: "silent" }),
        auth,
        oauthSettings,
        serverAdministration: serverSettings,
        projects: projectService,
        accessControl,
        academicData,
        teamEvaluation: teamEvaluationService
      })
    );
    server = app.listen(0);
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected a TCP server address.");
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  it("uses the same database owner account for application and migration access", async () => {
    const result = await pool.query<{
      owns_database: boolean;
      owns_schema: boolean;
      can_connect: boolean;
      can_create_schema: boolean;
      can_read_projects: boolean;
      can_read_migration_ledger: boolean;
    }>(`
      SELECT
        pg_get_userbyid(db_info.datdba) = current_user AS owns_database,
        pg_get_userbyid(namespace_info.nspowner) = current_user AS owns_schema,
        has_database_privilege(current_user, current_database(), 'CONNECT') AS can_connect,
        has_schema_privilege(current_user, 'cntxt', 'CREATE') AS can_create_schema,
        has_table_privilege(current_user, 'cntxt.project_drafts', 'SELECT') AS can_read_projects,
        has_table_privilege(current_user, 'cntxt.schema_migrations', 'SELECT') AS can_read_migration_ledger
      FROM pg_database AS db_info
      CROSS JOIN pg_namespace AS namespace_info
      WHERE db_info.datname = current_database() AND namespace_info.nspname = 'cntxt'
    `);
    expect(result.rows[0]).toMatchObject({
      owns_database: true,
      owns_schema: true,
      can_connect: true,
      can_create_schema: true,
      can_read_projects: true,
      can_read_migration_ledger: true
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

  it("scopes draft access by unique institutional email and active assigned groups", async () => {
    const teacher = fixtureTeachers[0];
    const otherTeacher = fixtureTeachers[1];
    if (!teacher || !otherTeacher) throw new Error("Expected both synthetic teacher fixtures.");

    const userResult = await pool.query<{ id: string }>(
      'SELECT id FROM cntxt."user" WHERE lower(btrim(email)) = lower(btrim($1))',
      [teacher.email]
    );
    const teacherUser = userResult.rows[0];
    if (!teacherUser) throw new Error("Expected the first synthetic teacher account.");
    const teacherEmailResult = await pool.query<{ teacher_email_institutional: string }>(
      "SELECT teacher_email_institutional FROM cntxt.teachers WHERE teacher_id = $1",
      [otherTeacher.id]
    );
    const originalOtherTeacherEmail = teacherEmailResult.rows[0]?.teacher_email_institutional;
    if (originalOtherTeacherEmail === undefined) throw new Error("Expected the second synthetic teacher record.");
    const groupResult = await pool.query<{ active: boolean }>(
      "SELECT active FROM cntxt.academic_groups WHERE period_id = $1 AND group_id = $2",
      [periodId, teacher.groupId]
    );
    const originalGroupActive = groupResult.rows[0]?.active;
    if (originalGroupActive === undefined) throw new Error("Expected the first synthetic teacher group.");

    const projectIds = [crypto.randomUUID(), crypto.randomUUID()];
    const seedDraft = async (fixture: (typeof fixtureTeachers)[number], projectId: string): Promise<void> => {
      await pool.query(
        `INSERT INTO cntxt.project_drafts
          (project_id, period_id, enrollment_period_id, group_id, course_code, teacher_id, group_number, payload)
         SELECT $1, $2, g.period_id, g.group_id, g.course_code, g.teacher_id, g.group_number, $3::jsonb
         FROM cntxt.academic_groups g
         WHERE g.period_id = $4 AND g.group_id = $5`,
        [
          projectId,
          operationalPeriodId,
          JSON.stringify({ titulo: `Borrador ${fixture.lastName}` }),
          periodId,
          fixture.groupId
        ]
      );
    };

    try {
      await seedDraft(teacher, projectIds[0] ?? crypto.randomUUID());
      await seedDraft(otherTeacher, projectIds[1] ?? crypto.randomUUID());
      await pool.query(
        `INSERT INTO cntxt.teacher_auth_links
          (teacher_id, auth_user_id, provider_issuer, provider_subject, linked_by)
         VALUES ($1, $2, 'urn:cntxt:legacy-test', $3, 'test')
         ON CONFLICT (teacher_id) DO UPDATE SET auth_user_id = EXCLUDED.auth_user_id`,
        [otherTeacher.id, teacherUser.id, teacherUser.id]
      );

      const signIn = async (email: string): Promise<Headers> => {
        const response = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
          method: "POST",
          headers: { origin: allowedOrigin, "content-type": "application/json" },
          body: JSON.stringify({ email, password: fixturePassword })
        });
        expect(response.status).toBe(200);
        const cookie = response.headers.get("set-cookie")?.split(";")[0] ?? "";
        return new Headers({ origin: allowedOrigin, cookie });
      };

      const teacherHeaders = await signIn(teacher.email);
      const teacherDrafts = await fetch(`${baseUrl}/api/proyectos/borradores`, { headers: teacherHeaders });
      expect(teacherDrafts.status).toBe(200);
      await expect(teacherDrafts.json()).resolves.toEqual([
        expect.objectContaining({ idGrupo: teacher.groupId, titulo: `Borrador ${teacher.lastName}` })
      ]);
      await pool.query("UPDATE cntxt.teachers SET teacher_email_institutional = $2 WHERE teacher_id = $1", [
        otherTeacher.id,
        teacher.email
      ]);
      const ambiguousTeacherDrafts = await fetch(`${baseUrl}/api/proyectos/borradores`, { headers: teacherHeaders });
      expect(ambiguousTeacherDrafts.status).toBe(200);
      await expect(ambiguousTeacherDrafts.json()).resolves.toEqual([]);
      await pool.query("UPDATE cntxt.teachers SET teacher_email_institutional = $2 WHERE teacher_id = $1", [
        otherTeacher.id,
        originalOtherTeacherEmail
      ]);

      const otherTeacherHeaders = await signIn(otherTeacher.email);
      const otherTeacherDrafts = await fetch(`${baseUrl}/api/proyectos/borradores`, {
        headers: otherTeacherHeaders
      });
      expect(otherTeacherDrafts.status).toBe(200);
      await expect(otherTeacherDrafts.json()).resolves.toEqual([
        expect.objectContaining({ idGrupo: otherTeacher.groupId, titulo: `Borrador ${otherTeacher.lastName}` })
      ]);

      await pool.query("UPDATE cntxt.academic_groups SET active = false WHERE period_id = $1 AND group_id = $2", [
        periodId,
        teacher.groupId
      ]);
      const revokedGroupDrafts = await fetch(`${baseUrl}/api/proyectos/borradores`, { headers: teacherHeaders });
      expect(revokedGroupDrafts.status).toBe(200);
      await expect(revokedGroupDrafts.json()).resolves.toEqual([]);
      await pool.query("UPDATE cntxt.academic_groups SET active = $3 WHERE period_id = $1 AND group_id = $2", [
        periodId,
        teacher.groupId,
        originalGroupActive
      ]);

      await pool.query("DELETE FROM cntxt.teacher_auth_links WHERE teacher_id = $1", [otherTeacher.id]);
      const draftsAfterLegacyLinkRemoval = await fetch(`${baseUrl}/api/proyectos/borradores`, {
        headers: teacherHeaders
      });
      expect(draftsAfterLegacyLinkRemoval.status).toBe(200);
      await expect(draftsAfterLegacyLinkRemoval.json()).resolves.toEqual([
        expect.objectContaining({ idGrupo: teacher.groupId, titulo: `Borrador ${teacher.lastName}` })
      ]);
      const repositoryDrafts = await new PostgresProjectRepository(authEnv).projectDraftsForUser({
        id: teacherUser.id,
        email: teacher.email
      });
      expect(repositoryDrafts).toEqual([
        expect.objectContaining({ idGrupo: teacher.groupId, titulo: `Borrador ${teacher.lastName}` })
      ]);
    } finally {
      await pool.query("UPDATE cntxt.teachers SET teacher_email_institutional = $2 WHERE teacher_id = $1", [
        otherTeacher.id,
        originalOtherTeacherEmail
      ]);
      await pool.query("UPDATE cntxt.academic_groups SET active = $3 WHERE period_id = $1 AND group_id = $2", [
        periodId,
        teacher.groupId,
        originalGroupActive
      ]);
      await pool.query("DELETE FROM cntxt.teacher_auth_links WHERE auth_user_id = $1", [teacherUser.id]);
      await pool.query("DELETE FROM cntxt.project_drafts WHERE project_id = ANY($1::text[])", [projectIds]);
    }
  });

  it("persists project updates transactionally and rejects stale versions and unauthorized groups", async () => {
    const teacher = fixtureTeachers[0];
    const otherTeacher = fixtureTeachers[1];
    if (!teacher || !otherTeacher) throw new Error("Expected both synthetic teacher fixtures.");

    const signInResponse = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { origin: allowedOrigin, "content-type": "application/json" },
      body: JSON.stringify({ email: teacher.email, password: fixturePassword })
    });
    expect(signInResponse.status).toBe(200);
    const cookie = signInResponse.headers.get("set-cookie")?.split(";")[0] ?? "";
    const headers = new Headers({ origin: allowedOrigin, cookie, "content-type": "application/json" });

    const currentProjectResponse = await fetch(`${baseUrl}/api/grupos/${teacher.groupId}/proyecto`, { headers });
    expect(currentProjectResponse.status).toBe(200);
    const currentProject = (await currentProjectResponse.json()) as {
      proyecto: { version: number };
    };

    const payload: ProyectoPayload = {
      idGrupo: teacher.groupId,
      expectedVersion: currentProject.proyecto.version,
      autorizacionDatos: true,
      titulo: "Proyecto de integración sintética",
      enunciado: "Descripción sintética para comprobar la transacción.",
      listaIras: ["IRA-TEST"],
      listaEvidenciasProducto: ["CNTXT-TEST-PRODUCT"],
      listaEvidenciasDesempeno: ["CNTXT-TEST-PERFORMANCE"],
      ModalidadMuestra: "CNTXT-TEST-MODALITY",
      detalleModalidadMuestra: "Detalle sintético.",
      listaLineasInvest: ["CNTXT-TEST-LINE"],
      listaAgendaCteiEx: ["CNTXT-TEST-AGENDA"],
      listaProyectos: [
        {
          numeroProyecto: 1,
          titulo: "Equipo sintético",
          contexto: ["CNTXT-TEST-CONTEXT"],
          esPia: false,
          integraciones: [],
          estudiantes: [{ identificacion: teacher.studentId, equipoNumero: 1 }]
        }
      ]
    };

    const savedResponse = await fetch(`${baseUrl}/api/grupos/${teacher.groupId}/proyecto`, {
      method: "PUT",
      headers,
      body: JSON.stringify(payload)
    });
    expect(savedResponse.status).toBe(200);
    const saved = (await savedResponse.json()) as { actualizado: boolean; version: number };
    expect(saved).toMatchObject({ actualizado: true, version: currentProject.proyecto.version + 1 });

    const staleResponse = await fetch(`${baseUrl}/api/grupos/${teacher.groupId}/proyecto`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ ...payload, titulo: "Cambio obsoleto" })
    });
    expect(staleResponse.status).toBe(409);

    const unauthorizedResponse = await fetch(`${baseUrl}/api/grupos/${otherTeacher.groupId}/proyecto`, {
      method: "PUT",
      headers,
      body: JSON.stringify({
        ...payload,
        idGrupo: otherTeacher.groupId,
        expectedVersion: undefined,
        titulo: "Intento no autorizado"
      })
    });
    expect(unauthorizedResponse.status).toBe(403);

    await pool.query("DROP TRIGGER IF EXISTS test_project_member_write_failure ON cntxt.team_members");
    await pool.query(`
      CREATE OR REPLACE FUNCTION cntxt.test_project_member_write_failure()
      RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'Synthetic project rollback test' USING ERRCODE = '23514';
      END;
      $$
    `);
    await pool.query(`
      CREATE TRIGGER test_project_member_write_failure
      BEFORE INSERT ON cntxt.team_members
      FOR EACH ROW EXECUTE FUNCTION cntxt.test_project_member_write_failure()
    `);
    try {
      const failedUpdateResponse = await fetch(`${baseUrl}/api/grupos/${teacher.groupId}/proyecto`, {
        method: "PUT",
        headers,
        body: JSON.stringify({ ...payload, expectedVersion: saved.version, titulo: "Cambio revertido" })
      });
      expect(failedUpdateResponse.status).toBe(422);

      const afterFailureResponse = await fetch(`${baseUrl}/api/grupos/${teacher.groupId}/proyecto`, { headers });
      const afterFailure = (await afterFailureResponse.json()) as {
        proyecto: { titulo: string; version: number; listaProyectos: Array<{ estudiantes: unknown[] }> };
      };
      expect(afterFailure.proyecto).toMatchObject({
        titulo: payload.titulo,
        version: saved.version,
        listaProyectos: [{ estudiantes: [{ identificacion: teacher.studentId }] }]
      });
      expect(afterFailure.proyecto.listaProyectos[0]?.estudiantes).toHaveLength(1);
    } finally {
      await pool.query("DROP TRIGGER IF EXISTS test_project_member_write_failure ON cntxt.team_members");
      await pool.query("DROP FUNCTION IF EXISTS cntxt.test_project_member_write_failure()");
    }
  });

  it("denies former team members after cancellation but respects an enrollment override", async () => {
    const student = fixtureTeachers[0];
    if (!student) throw new Error("Expected the first synthetic student fixture.");
    const studentActor = await configureStudentActor(student.studentId);
    const login = await (await test).test.login({ userId });
    const headers = new Headers(login.headers);
    headers.set("origin", allowedOrigin);

    await pool.query(
      `INSERT INTO cntxt.project_teams (project_id, team_number, team_title, project_type)
       VALUES ($1, 1, 'Equipo sintético', 'PA')
       ON CONFLICT (project_id, team_number) DO UPDATE SET team_title = EXCLUDED.team_title`,
      [student.projectId]
    );
    await pool.query(
      `INSERT INTO cntxt.project_team_memberships (project_id, team_number, student_id, selected_by)
       VALUES ($1, 1, $2, $3)`,
      [student.projectId, student.studentId, userId]
    );
    const enrollment = await pool.query<{ active: boolean; course_status: string }>(
      `SELECT active, course_status FROM cntxt.enrollments
       WHERE period_id = $1 AND group_id = $2 AND student_id = $3`,
      [periodId, student.groupId, student.studentId]
    );
    const originalEnrollment = enrollment.rows[0];
    if (!originalEnrollment) throw new Error("Expected the synthetic enrollment fixture.");

    try {
      const activeRead = await fetch(`${baseUrl}/api/student/submissions`, { headers });
      expect(activeRead.status).toBe(200);
      await expect(activeRead.json()).resolves.toEqual(
        expect.arrayContaining([expect.objectContaining({ projectId: student.projectId, teamNumber: 1 })])
      );

      await pool.query(
        `UPDATE cntxt.enrollments SET active = false, course_status = 'cancelada'
         WHERE period_id = $1 AND group_id = $2 AND student_id = $3`,
        [periodId, student.groupId, student.studentId]
      );
      const cancelledRead = await fetch(`${baseUrl}/api/student/submissions`, { headers });
      expect(cancelledRead.status).toBe(200);
      await expect(cancelledRead.json()).resolves.toEqual([]);

      const cancelledWrite = await fetch(`${baseUrl}/api/student/submissions/${student.projectId}`, {
        method: "PUT",
        headers: { ...Object.fromEntries(headers), "content-type": "application/json" },
        body: JSON.stringify({ title: "No access", summary: "No access", conclusions: "No access" })
      });
      expect(cancelledWrite.status).toBe(403);
      await expect(cancelledWrite.json()).resolves.toMatchObject({
        error: { code: "TEAM_SELECTION_NOT_ALLOWED" }
      });

      await pool.query(
        `INSERT INTO cntxt.academic_overrides
          (entity_type, period_id, entity_id, related_id, field_name, override_value, updated_by)
         VALUES ('enrollment', $1, $2, $3, 'course_status', 'matriculada', $4)
         ON CONFLICT (entity_type, period_id, entity_id, related_id, field_name)
         DO UPDATE SET override_value = EXCLUDED.override_value, updated_by = EXCLUDED.updated_by`,
        [periodId, student.groupId, student.studentId, userId]
      );
      const overrideRead = await fetch(`${baseUrl}/api/student/submissions`, { headers });
      expect(overrideRead.status).toBe(200);
      await expect(overrideRead.json()).resolves.toEqual(
        expect.arrayContaining([expect.objectContaining({ projectId: student.projectId, teamNumber: 1 })])
      );

      const overrideWrite = await fetch(`${baseUrl}/api/student/submissions/${student.projectId}`, {
        method: "PUT",
        headers: { ...Object.fromEntries(headers), "content-type": "application/json" },
        body: JSON.stringify({ title: "Override", summary: "Active override", conclusions: "Allowed" })
      });
      expect(overrideWrite.status).toBe(200);
    } finally {
      await pool.query("DELETE FROM cntxt.project_teams WHERE project_id = $1", [student.projectId]);
      await pool.query(
        `DELETE FROM cntxt.academic_overrides
         WHERE entity_type = 'enrollment' AND period_id = $1 AND entity_id = $2 AND related_id = $3
           AND field_name = 'course_status'`,
        [periodId, student.groupId, student.studentId]
      );
      await pool.query(
        `UPDATE cntxt.enrollments SET active = $4, course_status = $5
         WHERE period_id = $1 AND group_id = $2 AND student_id = $3`,
        [periodId, student.groupId, student.studentId, originalEnrollment.active, originalEnrollment.course_status]
      );
      await restoreStudentActor(student.studentId, studentActor);
    }
  });

  it("persists team selection, submissions, teacher evaluation, publication, and guest access", async () => {
    const student = fixtureTeachers[0];
    const otherTeacher = fixtureTeachers[1];
    if (!student || !otherTeacher) throw new Error("Expected both synthetic teacher fixtures.");
    const studentActor = await configureStudentActor(student.studentId);

    const studentLogin = await (await test).test.login({ userId });
    const studentHeaders = new Headers(studentLogin.headers);
    studentHeaders.set("origin", allowedOrigin);
    studentHeaders.set("content-type", "application/json");
    const teamNumbers = [997, 998];
    const teamTitle = "Equipo de ciclo e2e";
    await pool.query(
      `INSERT INTO cntxt.project_teams (project_id, team_number, team_title, project_type)
       VALUES ($1, 997, $2, 'PA'), ($1, 998, 'Equipo alternativo e2e', 'PA')
       ON CONFLICT (project_id, team_number) DO UPDATE SET team_title = EXCLUDED.team_title`,
      [student.projectId, teamTitle]
    );
    try {
      const optionsResponse = await fetch(`${baseUrl}/api/student/teams`, { headers: studentHeaders });
      expect(optionsResponse.status).toBe(200);
      await expect(optionsResponse.json()).resolves.toEqual(
        expect.arrayContaining([
          expect.objectContaining({ projectId: student.projectId, teamNumber: 997, published: false }),
          expect.objectContaining({ projectId: student.projectId, teamNumber: 998, published: false })
        ])
      );

      const concurrentSelections = await Promise.all(
        teamNumbers.map((teamNumber) =>
          fetch(`${baseUrl}/api/student/teams`, {
            method: "PUT",
            headers: studentHeaders,
            body: JSON.stringify({ projectId: student.projectId, teamNumber })
          })
        )
      );
      expect(concurrentSelections.map((response) => response.status)).toEqual([200, 200]);
      const selectedMembership = await pool.query<{ team_number: number }>(
        `SELECT team_number FROM cntxt.project_team_memberships
         WHERE project_id = $1 AND student_id = $2`,
        [student.projectId, student.studentId]
      );
      expect(selectedMembership.rows).toHaveLength(1);
      expect(teamNumbers).toContain(selectedMembership.rows[0]?.team_number);

      const selectTeam = await fetch(`${baseUrl}/api/student/teams`, {
        method: "PUT",
        headers: studentHeaders,
        body: JSON.stringify({ projectId: student.projectId, teamNumber: 997 })
      });
      expect(selectTeam.status).toBe(200);

      const initialSubmission = await fetch(`${baseUrl}/api/student/submissions/${student.projectId}`, {
        method: "PUT",
        headers: studentHeaders,
        body: JSON.stringify({ title: "Entrega inicial", summary: "Resumen sintético", conclusions: "Conclusión" })
      });
      expect(initialSubmission.status).toBe(200);
      await expect(initialSubmission.json()).resolves.toMatchObject({ version: 1 });
      const concurrentSubmissions = await Promise.all(
        ["Entrega concurrente A", "Entrega concurrente B"].map((title) =>
          fetch(`${baseUrl}/api/student/submissions/${student.projectId}`, {
            method: "PUT",
            headers: studentHeaders,
            body: JSON.stringify({ title, summary: "Resumen sintético", conclusions: "Conclusión" })
          })
        )
      );
      expect(concurrentSubmissions.map((response) => response.status)).toEqual([200, 200]);
      const savedVersions = await Promise.all(
        concurrentSubmissions.map(async (response) => ((await response.json()) as { version: number }).version)
      );
      expect(savedVersions.sort((left, right) => left - right)).toEqual([2, 3]);

      const teacherLogin = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
        method: "POST",
        headers: { origin: allowedOrigin, "content-type": "application/json" },
        body: JSON.stringify({ email: student.email, password: fixturePassword })
      });
      expect(teacherLogin.status).toBe(200);
      const teacherHeaders = new Headers({
        origin: allowedOrigin,
        cookie: teacherLogin.headers.get("set-cookie")?.split(";")[0] ?? "",
        "content-type": "application/json"
      });
      const otherTeacherLogin = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
        method: "POST",
        headers: { origin: allowedOrigin, "content-type": "application/json" },
        body: JSON.stringify({ email: otherTeacher.email, password: fixturePassword })
      });
      const otherTeacherHeaders = new Headers({
        origin: allowedOrigin,
        cookie: otherTeacherLogin.headers.get("set-cookie")?.split(";")[0] ?? ""
      });
      const deniedEvaluation = await fetch(`${baseUrl}/api/teacher/evaluations/${student.groupId}`, {
        headers: otherTeacherHeaders
      });
      expect(deniedEvaluation.status).toBe(403);

      const teamsResponse = await fetch(`${baseUrl}/api/teacher/evaluations/${student.groupId}`, {
        headers: teacherHeaders
      });
      expect(teamsResponse.status).toBe(200);
      await expect(teamsResponse.json()).resolves.toMatchObject({
        teams: expect.arrayContaining([
          expect.objectContaining({
            projectId: student.projectId,
            teamNumber: 997,
            submission: expect.objectContaining({ summary: "Resumen sintético" }),
            evaluation: null
          })
        ])
      });

      const evaluationUrl = `${baseUrl}/api/teacher/evaluations/${student.groupId}/997`;
      const draftEvaluation = await fetch(evaluationUrl, {
        method: "PUT",
        headers: teacherHeaders,
        body: JSON.stringify({
          projectId: student.projectId,
          alignmentScore: 4,
          contextScore: 3,
          feasibilityScore: null,
          evidenceScore: null,
          observations: "Evaluación aún no publicada.",
          publish: false
        })
      });
      expect(draftEvaluation.status).toBe(200);
      const hiddenResults = await fetch(`${baseUrl}/api/results`, { headers: studentHeaders });
      expect(hiddenResults.status).toBe(200);
      await expect(hiddenResults.json()).resolves.toEqual([]);
      const hiddenSubmission = await fetch(`${baseUrl}/api/student/submissions`, { headers: studentHeaders });
      await expect(hiddenSubmission.json()).resolves.toEqual(
        expect.arrayContaining([expect.objectContaining({ teamNumber: 997, evaluation: null })])
      );

      const incompletePublication = await fetch(evaluationUrl, {
        method: "PUT",
        headers: teacherHeaders,
        body: JSON.stringify({
          projectId: student.projectId,
          alignmentScore: 4,
          contextScore: 3,
          feasibilityScore: null,
          evidenceScore: 4,
          observations: "No debe publicarse sin todos los criterios.",
          publish: true
        })
      });
      expect(incompletePublication.status).toBe(422);

      const publishedEvaluation = await fetch(evaluationUrl, {
        method: "PUT",
        headers: teacherHeaders,
        body: JSON.stringify({
          projectId: student.projectId,
          alignmentScore: 4,
          contextScore: 3,
          feasibilityScore: 5,
          evidenceScore: 4,
          observations: "Evaluación sintética publicada.",
          publish: true
        })
      });
      expect(publishedEvaluation.status).toBe(200);
      await expect(publishedEvaluation.json()).resolves.toMatchObject({ total: 4 });

      const publishedResults = await fetch(`${baseUrl}/api/results`, { headers: studentHeaders });
      expect(publishedResults.status).toBe(200);
      await expect(publishedResults.json()).resolves.toEqual([
        expect.objectContaining({
          projectId: student.projectId,
          teamNumber: 997,
          evaluation: expect.objectContaining({
            alignmentScore: 4,
            contextScore: 3,
            feasibilityScore: 5,
            evidenceScore: 4,
            total: 4
          })
        })
      ]);

      const lockedSubmission = await fetch(`${baseUrl}/api/student/submissions/${student.projectId}`, {
        method: "PUT",
        headers: studentHeaders,
        body: JSON.stringify({ title: "Cambio posterior", summary: "No permitido", conclusions: "No permitido" })
      });
      expect(lockedSubmission.status).toBe(409);
      const lockedTeamChange = await fetch(`${baseUrl}/api/student/teams`, {
        method: "PUT",
        headers: studentHeaders,
        body: JSON.stringify({ projectId: student.projectId, teamNumber: 998 })
      });
      expect(lockedTeamChange.status).toBe(409);
      const lockedEvaluation = await fetch(evaluationUrl, {
        method: "PUT",
        headers: teacherHeaders,
        body: JSON.stringify({
          projectId: student.projectId,
          alignmentScore: 5,
          contextScore: 5,
          feasibilityScore: 5,
          evidenceScore: 5,
          observations: "No debe cambiarse.",
          publish: false
        })
      });
      expect(lockedEvaluation.status).toBe(409);

      await pool.query(
        `INSERT INTO cntxt.site_user_roles (auth_user_id, role_code, granted_by) VALUES ($1, 'guest', $1)
         ON CONFLICT (auth_user_id, role_code) DO NOTHING`,
        [userId]
      );
      await pool.query(
        `INSERT INTO cntxt.guest_project_access (auth_user_id, project_id, granted_by)
         VALUES ($1, $2, $1) ON CONFLICT (auth_user_id, project_id) DO NOTHING`,
        [userId, student.projectId]
      );
      const guestResponse = await fetch(`${baseUrl}/api/guest/projects`, { headers: studentHeaders });
      expect(guestResponse.status).toBe(200);
      const guestSummaries = (await guestResponse.json()) as Array<Record<string, unknown>>;
      const projectMetadata = await pool.query<{ project_title: string; project_statement: string }>(
        `SELECT project_title, project_statement FROM cntxt.classroom_projects WHERE project_id = $1`,
        [student.projectId]
      );
      const project = projectMetadata.rows[0];
      if (!project) throw new Error("Expected the synthetic classroom project.");
      expect(guestSummaries).toEqual([
        {
          projectId: student.projectId,
          title: project.project_title,
          summary: project.project_statement,
          teams: [teamTitle, "Equipo alternativo e2e"]
        }
      ]);
      expect(JSON.stringify(guestSummaries)).not.toContain("Resumen sintético");
      const deniedGuestAccess = await fetch(`${baseUrl}/api/guest/projects`, { headers: teacherHeaders });
      expect(deniedGuestAccess.status).toBe(403);
    } finally {
      await pool.query("DELETE FROM cntxt.guest_project_access WHERE auth_user_id = $1 AND project_id = $2", [
        userId,
        student.projectId
      ]);
      await pool.query("DELETE FROM cntxt.site_user_roles WHERE auth_user_id = $1 AND role_code = 'guest'", [userId]);
      await pool.query("DELETE FROM cntxt.project_teams WHERE project_id = $1 AND team_number = ANY($2::integer[])", [
        student.projectId,
        teamNumbers
      ]);
      await restoreStudentActor(student.studentId, studentActor);
    }
  });

  it("denies authenticated non-administrators every Server settings endpoint", async () => {
    const login = await (await test).test.login({ userId });
    const headers = new Headers(login.headers);
    headers.set("origin", allowedOrigin);
    const routes: Array<{ path: string; method: string; body?: string }> = [
      { path: "/api/admin/server/settings", method: "GET" },
      { path: "/api/admin/server/general", method: "PUT", body: "{}" },
      { path: "/api/admin/server/sessions", method: "PUT", body: "{}" },
      { path: "/api/admin/server/maintenance", method: "PUT", body: "{}" },
      { path: "/api/admin/server/cleanup", method: "POST", body: '{"confirm":true}' },
      { path: "/api/admin/server/diagnostics", method: "GET" },
      { path: "/api/admin/server/authentication", method: "GET" },
      { path: "/api/admin/server/authentication", method: "PUT", body: "{}" },
      { path: "/api/admin/auth-settings", method: "GET" },
      { path: "/api/admin/auth-settings", method: "PUT", body: "{}" }
    ];
    for (const route of routes) {
      const response = await fetch(`${baseUrl}${route.path}`, {
        method: route.method,
        headers: {
          ...Object.fromEntries(headers),
          ...(route.body ? { "content-type": "application/json" } : {})
        },
        ...(route.body ? { body: route.body } : {})
      });
      expect(response.status, `${route.method} ${route.path}`).toBe(403);
      await expect(response.json()).resolves.toMatchObject({ error: { code: "ADMIN_REQUIRED" } });
    }
  });

  it("enforces maintenance mode for ordinary users while preserving administrator access", async () => {
    const login = await (await test).test.login({ userId });
    const headers = new Headers(login.headers);
    headers.set("origin", allowedOrigin);
    maintenanceEnabled = true;
    try {
      const denied = await fetch(`${baseUrl}/api/admin/access`, { headers });
      expect(denied.status).toBe(503);
      await expect(denied.json()).resolves.toMatchObject({
        error: { code: "MAINTENANCE_MODE", message: "Mantenimiento de prueba." }
      });

      await pool.query("INSERT INTO cntxt.admin_users (auth_user_id, granted_by) VALUES ($1, $1)", [userId]);
      const administrator = await fetch(`${baseUrl}/api/admin/access`, { headers });
      expect(administrator.status).toBe(200);
      await expect(administrator.json()).resolves.toMatchObject({ isAdmin: true });
    } finally {
      await pool.query("DELETE FROM cntxt.admin_users WHERE auth_user_id = $1", [userId]);
      maintenanceEnabled = false;
    }
  });

  it("persists all ordinary account roles atomically without requiring academic records", async () => {
    const login = await (await test).test.login({ userId });
    const headers = new Headers(login.headers);
    headers.set("origin", allowedOrigin);
    headers.set("content-type", "application/json");
    const accountId = `CNTXT-TEST-CREDENTIAL-${crypto.randomUUID()}`;
    const auditStart = await pool.query<{ audit_id: number | string }>(
      "SELECT coalesce(max(audit_id), 0) AS audit_id FROM cntxt.academic_admin_audit"
    );
    const auditStartId = Number(auditStart.rows[0]?.audit_id ?? 0);

    await pool.query(
      `INSERT INTO cntxt.account (id, "accountId", "providerId", "userId", "updatedAt")
       VALUES ($1, $2, 'credential', $3, now())`,
      [accountId, accountId, userId]
    );
    await pool.query("INSERT INTO cntxt.admin_users (auth_user_id, granted_by) VALUES ($1, $1)", [userId]);

    try {
      const access = await fetch(`${baseUrl}/api/admin/access`, { headers });
      expect(access.status).toBe(200);
      await expect(access.json()).resolves.toMatchObject({ isAdmin: true });

      const roleUpdate = await fetch(`${baseUrl}/api/admin/users/${userId}/roles`, {
        method: "PUT",
        headers,
        body: JSON.stringify({ roles: ["teacher", "student", "administrative", "guest"] })
      });
      expect(roleUpdate.status).toBe(200);
      await expect(
        pool.query("SELECT role_code FROM cntxt.site_user_roles WHERE auth_user_id = $1 ORDER BY role_code", [userId])
      ).resolves.toMatchObject({
        rows: [
          { role_code: "administrative" },
          { role_code: "guest" },
          { role_code: "student" },
          { role_code: "teacher" }
        ]
      });

      const teacherRoleRemoved = await fetch(`${baseUrl}/api/admin/users/${userId}/roles/teacher`, {
        method: "DELETE",
        headers
      });
      expect(teacherRoleRemoved.status).toBe(200);
      await expect(
        pool.query("SELECT role_code FROM cntxt.site_user_roles WHERE auth_user_id = $1 ORDER BY role_code", [userId])
      ).resolves.toMatchObject({
        rows: [{ role_code: "administrative" }, { role_code: "guest" }, { role_code: "student" }]
      });

      const permissionsUpdate = await fetch(`${baseUrl}/api/admin/roles/guest`, {
        method: "PUT",
        headers,
        body: JSON.stringify({ permissions: ["guest.summary"] })
      });
      expect(permissionsUpdate.status).toBe(200);
      await expect(
        pool.query(
          "SELECT permission_code FROM cntxt.site_role_permissions WHERE role_code = 'guest' ORDER BY permission_code"
        )
      ).resolves.toMatchObject({ rows: [{ permission_code: "guest.summary" }] });

      const projectId = fixtureTeachers[0]?.projectId;
      if (!projectId) throw new Error("Expected the first synthetic project fixture.");
      const guestAccessAssigned = await fetch(`${baseUrl}/api/admin/guest-access`, {
        method: "PUT",
        headers,
        body: JSON.stringify({ authUserId: userId, projectId, assigned: true })
      });
      expect(guestAccessAssigned.status).toBe(200);
      await expect(
        pool.query("SELECT 1 FROM cntxt.guest_project_access WHERE auth_user_id = $1 AND project_id = $2", [
          userId,
          projectId
        ])
      ).resolves.toMatchObject({ rowCount: 1 });

      const guestAccessRemoved = await fetch(`${baseUrl}/api/admin/guest-access`, {
        method: "PUT",
        headers,
        body: JSON.stringify({ authUserId: userId, projectId, assigned: false })
      });
      expect(guestAccessRemoved.status).toBe(200);
      await expect(
        pool.query("SELECT 1 FROM cntxt.guest_project_access WHERE auth_user_id = $1 AND project_id = $2", [
          userId,
          projectId
        ])
      ).resolves.toMatchObject({ rowCount: 0 });

      const protectedAdministratorRole = await fetch(`${baseUrl}/api/admin/users/${userId}/roles`, {
        method: "PUT",
        headers,
        body: JSON.stringify({ roles: ["administrator"] })
      });
      expect(protectedAdministratorRole.status).toBe(422);
      await expect(protectedAdministratorRole.json()).resolves.toMatchObject({
        error: { code: "PROTECTED_ROLE" }
      });

      const audit = await pool.query<{ action: string; actor_user_id: string }>(
        `SELECT action, actor_user_id FROM cntxt.academic_admin_audit
         WHERE actor_user_id = $1 AND audit_id > $2 ORDER BY audit_id`,
        [userId, auditStartId]
      );
      expect(audit.rows.map((row) => row.action)).toEqual([
        "site_roles_updated",
        "site_role_removed",
        "role_permissions_updated",
        "guest_project_assigned",
        "guest_project_removed"
      ]);
      expect(audit.rows.every((row) => row.actor_user_id === userId)).toBe(true);
    } finally {
      await pool.query("DELETE FROM cntxt.guest_project_access WHERE auth_user_id = $1", [userId]);
      await pool.query("DELETE FROM cntxt.admin_users WHERE auth_user_id = $1", [userId]);
      await pool.query("DELETE FROM cntxt.site_user_roles WHERE auth_user_id = $1", [userId]);
      await pool.query("DELETE FROM cntxt.academic_admin_audit WHERE actor_user_id = $1 AND audit_id > $2", [
        userId,
        auditStartId
      ]);
      await pool.query("DELETE FROM cntxt.account WHERE id = $1", [accountId]);
    }
  });
});
const env = createTestAppDependencies().env;
const servers: Array<ReturnType<ReturnType<typeof createApp>["listen"]>> = [];

const startServer = async (overrides: TestAppDependencyOverrides = {}) => {
  const server = createApp(createTestAppDependencies({ env, ...overrides })).listen(0);
  servers.push(server);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected a TCP server address.");
  return `http://127.0.0.1:${address.port}`;
};

type OptionalKeys<T> = {
  [Key in keyof T]-?: T extends Required<Pick<T, Key>> ? never : Key;
}[keyof T];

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
  it("requires one complete, named dependency object to create the production application", () => {
    expectTypeOf<Parameters<typeof createApp>>().toEqualTypeOf<[dependencies: AppDependencies]>();
    expectTypeOf<OptionalKeys<AppDependencies>>().toEqualTypeOf<never>();
    expect(Object.keys(createTestAppDependencies()).sort()).toEqual(
      [
        "accessControl",
        "academicAdministration",
        "academicCsvReader",
        "academicData",
        "academicImports",
        "auth",
        "branding",
        "databaseHealth",
        "env",
        "logger",
        "oauthSettings",
        "projects",
        "serverAdministration",
        "teamEvaluation"
      ].sort()
    );
  });

  it("registers every production route family when supplied complete dependencies", async () => {
    const getSession = vi.fn(async () => ({
      user: {
        id: "route-registration-test",
        email: "route-registration@example.test",
        name: "Route Registration Test",
        emailVerified: true
      }
    }));
    const auth = {
      snapshot: () => ({
        auth: { api: { getSession } } as unknown as ReturnType<typeof createAuth>,
        allowedDomains: ["example.test"],
        allowedOrigins: [env.ALLOWED_ORIGIN],
        passwordEnabled: true,
        googleEnabled: false
      })
    };
    const failWhenCalled = async (): Promise<never> => {
      throw new Error("Route registration probe.");
    };
    const oauthRead = vi.fn(failWhenCalled);
    const brandingRead = vi.fn(failWhenCalled);
    const userAccess = vi.fn(failWhenCalled);
    const projectDrafts = vi.fn(failWhenCalled);
    const academicRecords = vi.fn(failWhenCalled);
    const academicCatalogs = vi.fn(failWhenCalled);
    const importHistory = vi.fn(failWhenCalled);
    const studentTeams = vi.fn(failWhenCalled);
    const serverSettingsRead = vi.fn(failWhenCalled);
    const maintenanceStatus = vi.fn(async () => ({ enabled: false, message: "" }));
    const databasePing = vi.fn(async () => undefined);
    const baseUrl = await startServer({
      auth,
      oauthSettings: { read: oauthRead },
      serverAdministration: { maintenanceStatus, read: serverSettingsRead },
      accessControl: { siteAccessForUser: userAccess },
      projects: { draftsForUser: projectDrafts },
      academicAdministration: { listRecords: academicRecords },
      academicData: { catalogs: academicCatalogs },
      academicImports: { list: importHistory },
      teamEvaluation: { studentTeamOptions: studentTeams },
      branding: { siteBranding: brandingRead },
      databaseHealth: { ping: databasePing }
    });

    const requests = [
      { path: "/api/admin/server/authentication", handler: oauthRead },
      { path: "/api/site/branding", handler: brandingRead },
      { path: "/api/admin/access", handler: userAccess },
      { path: "/api/proyectos/borradores", handler: projectDrafts },
      { path: "/api/admin/records?entity=teacher", handler: academicRecords },
      { path: "/api/catalogos", handler: academicCatalogs },
      { path: "/api/admin/imports", handler: importHistory },
      { path: "/api/student/teams", handler: studentTeams },
      { path: "/api/admin/server/settings", handler: serverSettingsRead }
    ];
    for (const { path, handler } of requests) {
      const response = await fetch(`${baseUrl}${path}`, { headers: { origin: env.ALLOWED_ORIGIN } });
      expect(response.status, path).toBe(500);
      expect(handler, path).toHaveBeenCalledOnce();
    }

    const maintenance = await fetch(`${baseUrl}/api/site/maintenance`);
    expect(maintenance.status).toBe(200);
    expect(maintenanceStatus).toHaveBeenCalled();

    const health = await fetch(`${baseUrl}/health`);
    expect(health.status).toBe(200);
    await expect(health.json()).resolves.toEqual({ status: "ok", service: "cntxt-api", database: "postgres" });
    expect(databasePing).toHaveBeenCalledOnce();

    const authOptions = await fetch(`${baseUrl}/api/auth/options`, { headers: { origin: env.ALLOWED_ORIGIN } });
    expect(authOptions.status).toBe(200);
  });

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

  it("registers the public maintenance endpoint before any auth-options request", async () => {
    const maintenanceStatus = vi.fn(async () => ({ enabled: true, message: "Mantenimiento programado." }));
    const baseUrl = await startServer({ serverAdministration: { maintenanceStatus } });

    const response = await fetch(`${baseUrl}/api/site/maintenance`);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ enabled: true, message: "Mantenimiento programado." });
    expect(maintenanceStatus).toHaveBeenCalledOnce();
  });

  it("returns an Express not-found response for unregistered routes", async () => {
    const baseUrl = await startServer();
    const response = await fetch(`${baseUrl}/not-a-route`);

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: { code: "NOT_FOUND", message: "La ruta no existe." }
    });
  });

  it("preserves authentication requirements for API routes", async () => {
    const baseUrl = await startServer();
    const response = await fetch(`${baseUrl}/api/contexto`, {
      headers: { origin: "https://cntxt.example" }
    });

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "AUTH_REQUIRED" } });
  });

  it("allows a verified, explicitly provisioned guest account outside the institutional domain", async () => {
    const getSession = vi.fn(async () => ({
      user: {
        id: "guest-user",
        email: "guest@external.example",
        name: "Invitado",
        emailVerified: true
      }
    }));
    const authRuntime = {
      snapshot: () => ({
        auth: { api: { getSession } } as unknown as ReturnType<typeof createAuth>,
        allowedDomains: ["example.test"],
        allowedOrigins: [env.ALLOWED_ORIGIN],
        passwordEnabled: true,
        googleEnabled: false
      })
    };
    const siteAccessForUser = vi.fn(async () => ({
      isAdmin: false,
      roles: ["guest" as const],
      permissions: ["guest.summary" as const]
    }));
    const baseUrl = await startServer({
      auth: authRuntime,
      accessControl: { siteAccessForUser }
    });

    const response = await fetch(`${baseUrl}/api/admin/access`, { headers: { origin: env.ALLOWED_ORIGIN } });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      isAdmin: false,
      roles: ["guest"],
      permissions: ["guest.summary"]
    });
    expect(siteAccessForUser).toHaveBeenCalledWith("guest-user");
  });

  it("does not grant access to an external verified account without an explicit guest role", async () => {
    const getSession = vi.fn(async () => ({
      user: {
        id: "unprovisioned-user",
        email: "person@external.example",
        name: "Cuenta externa",
        emailVerified: true
      }
    }));
    const authRuntime = {
      snapshot: () => ({
        auth: { api: { getSession } } as unknown as ReturnType<typeof createAuth>,
        allowedDomains: ["example.test"],
        allowedOrigins: [env.ALLOWED_ORIGIN],
        passwordEnabled: true,
        googleEnabled: false
      })
    };
    const siteAccessForUser = vi.fn(async () => ({ isAdmin: false, roles: [], permissions: [] }));
    const baseUrl = await startServer({
      auth: authRuntime,
      accessControl: { siteAccessForUser }
    });

    const response = await fetch(`${baseUrl}/api/admin/access`, { headers: { origin: env.ALLOWED_ORIGIN } });

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "AUTH_REQUIRED" } });
    expect(siteAccessForUser).toHaveBeenCalledWith("unprovisioned-user");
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
    const baseUrl = await startServer({ auth: authRuntime });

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
    const baseUrl = await startServer({ auth: authRuntime, oauthSettings: settingsMock });
    const response = await fetch(`${baseUrl}/api/admin/auth-settings`, {
      headers: { origin: env.ALLOWED_ORIGIN }
    });

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "AUTH_REQUIRED" } });
    expect(settingsMock.read).not.toHaveBeenCalled();
  });

  it("requires a site administrator for every Server configuration route", async () => {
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
    const oauthStore = { read: vi.fn(), update: vi.fn() };
    const serverStore = {
      maintenanceStatus: vi.fn(async () => ({ enabled: false, message: "" })),
      read: vi.fn(),
      updateGeneral: vi.fn(),
      updateSessions: vi.fn(),
      updateMaintenance: vi.fn(),
      cleanupExpiredSessions: vi.fn(),
      recordTemporaryUploadCleanup: vi.fn()
    };
    const baseUrl = await startServer({
      auth: authRuntime,
      oauthSettings: oauthStore,
      serverAdministration: serverStore
    });
    const routes: Array<{ path: string; method: string; body?: string }> = [
      { path: "/api/admin/server/settings", method: "GET" },
      { path: "/api/admin/server/general", method: "PUT", body: "{}" },
      { path: "/api/admin/server/sessions", method: "PUT", body: "{}" },
      { path: "/api/admin/server/maintenance", method: "PUT", body: "{}" },
      { path: "/api/admin/server/cleanup", method: "POST", body: '{"confirm":true}' },
      { path: "/api/admin/server/diagnostics", method: "GET" },
      { path: "/api/admin/server/authentication", method: "GET" },
      { path: "/api/admin/server/authentication", method: "PUT", body: "{}" }
    ];
    for (const route of routes) {
      const response = await fetch(`${baseUrl}${route.path}`, {
        method: route.method,
        headers: {
          origin: env.ALLOWED_ORIGIN,
          ...(route.body ? { "content-type": "application/json" } : {})
        },
        ...(route.body ? { body: route.body } : {})
      });
      expect(response.status, `${route.method} ${route.path}`).toBe(401);
      await expect(response.json()).resolves.toMatchObject({ error: { code: "AUTH_REQUIRED" } });
    }
    expect(serverStore.read).not.toHaveBeenCalled();
    expect(oauthStore.read).not.toHaveBeenCalled();
  });
});
