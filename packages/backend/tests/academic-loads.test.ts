import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";
import { Client, Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { BackendEnv } from "../src/env";
import {
  buildAcademicLoadPlan,
  rejectReferencedAcademicGroups,
  type InstitutionalCsvRecord
} from "../src/domain/academic-imports/plan";
import { buildAcademicLoadSummary } from "../src/domain/academic-imports/summary";
import { AcademicImportService } from "../src/application/academic-imports/academic-import-service";
import { PostgresAcademicImportRepository } from "../src/infrastructure/postgres/repositories/academic-import-repository";
import {
  ACTIVE_IMPORT_LEASE_NAME,
  PostgresActiveImportLease
} from "../src/infrastructure/postgres/active-import-lease";
import type { SiteAuthorizationPort } from "../src/application/ports/site-authorization";
import { ApplicationError } from "../src/application/errors";
import { assertDedicatedDatabaseUrl } from "../../../apps/api/src/database-safety";

const shutdownLockScript = fileURLToPath(new URL("../../../scripts/hold-import-shutdown-lock.mjs", import.meta.url));

const startShutdownLockProcess = (databaseUrl: string) => {
  const child = spawn(process.execPath, [shutdownLockScript, databaseUrl], {
    stdio: ["ignore", "pipe", "pipe"]
  });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    stdout += chunk;
  });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => {
    stderr += chunk;
  });
  const exit = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
    child.once("exit", (code, signal) => resolve({ code, signal }));
  });

  const waitForLine = (expected: string): Promise<void> =>
    new Promise((resolve, reject) => {
      const hasLine = () => stdout.split(/\r?\n/).includes(expected);
      if (hasLine()) {
        resolve();
        return;
      }
      if (child.exitCode !== null || child.signalCode !== null) {
        reject(new Error(`Lock helper exited before ${expected}. stdout=${stdout} stderr=${stderr}`));
        return;
      }

      const cleanup = () => {
        clearTimeout(timeout);
        child.stdout.off("data", onData);
        child.off("exit", onExit);
      };
      const onData = () => {
        if (!hasLine()) return;
        cleanup();
        resolve();
      };
      const onExit = () => {
        cleanup();
        reject(new Error(`Lock helper exited before ${expected}. stdout=${stdout} stderr=${stderr}`));
      };
      const timeout = setTimeout(() => {
        cleanup();
        reject(new Error(`Timed out waiting for ${expected}. stdout=${stdout} stderr=${stderr}`));
      }, 10_000);
      child.stdout.on("data", onData);
      child.once("exit", onExit);
    });

  const waitForExit = async (): Promise<{ code: number | null; signal: NodeJS.Signals | null }> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        exit,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`Lock helper did not exit. stdout=${stdout} stderr=${stderr}`)),
            10_000
          );
        })
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  const stop = async (): Promise<void> => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGTERM");
      let timer: ReturnType<typeof setTimeout> | undefined;
      const exited = await Promise.race([
        exit.then(() => true),
        new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(false), 5_000);
        })
      ]);
      if (timer) clearTimeout(timer);
      if (!exited) {
        child.kill("SIGKILL");
        await exit;
      }
    }
  };

  return { child, waitForLine, waitForExit, stop };
};

const record = (changes: Partial<InstitutionalCsvRecord> = {}): InstitutionalCsvRecord => ({
  Periodo: "20262",
  CodigoEstudiante: "STU-001",
  Identificacion: "STUDENT-001",
  ApellidosDeEstudiante: "Pérez",
  NombresDeEstudiante: "Ana",
  EmailInstitucional: "ana@example.test",
  CodigoInterno: "COURSE-001",
  Asignatura: "Course 001",
  AsignaturaSinonimo: "COURSE-001 - Course 001",
  Grupo: "01",
  Jornada: "Mañana",
  EstadoDeAsignatura: "Matriculada",
  Horario: "Lunes 08:00",
  IdentificacionDocente: "TEACHER-001",
  ApellidosDeDocente: "Gómez",
  NombresDeDocente: "Luis",
  EmailInstitucionalDocente: "luis@example.test",
  ...changes
});

const records = async function* (rows: InstitutionalCsvRecord[]): AsyncGenerator<InstitutionalCsvRecord> {
  yield* rows;
};

describe("academic load normalization", () => {
  it("keeps the first student and teacher data while retaining distinct course aliases", async () => {
    const plan = await buildAcademicLoadPlan(
      records([
        record({
          Programa: "Programa A",
          Departamento: "Departamento A",
          AsignaturaSinonimo: "ME0010 - Nombre A"
        }),
        record({
          CodigoEstudiante: "A DIFFERENT STUDENT CODE",
          NombresDeEstudiante: "A different name",
          EmailInstitucional: "different@example.test",
          IdentificacionDocente: "TEACHER-001",
          NombresDeDocente: "A different teacher name",
          EmailInstitucionalDocente: "different-teacher@example.test",
          Asignatura: "Different course display name",
          Programa: "Programa B",
          Departamento: "Departamento B",
          AsignaturaSinonimo: "ME0010 - Nombre B"
        })
      ])
    );
    expect(plan.sourceRows).toBe(2);
    expect(plan.acceptedRows).toBe(2);
    expect(plan.students).toHaveLength(1);
    expect(plan.teachers).toHaveLength(1);
    expect(plan.courses).toHaveLength(1);
    expect(plan.groups).toHaveLength(1);
    expect(plan.enrollments).toHaveLength(1);
    expect(plan.duplicateRows).toBe(1);
    expect(plan.students[0]).toMatchObject({
      studentId: "STUDENT-001",
      studentCode: "STU-001",
      firstName: "Ana",
      institutionalEmail: "ana@example.test"
    });
    expect(plan.teachers[0]).toMatchObject({
      teacherId: "TEACHER-001",
      firstName: "Luis",
      institutionalEmail: "luis@example.test"
    });
    expect(plan.courses[0]).toMatchObject({ courseCode: "COURSE-001", courseName: "Course 001" });
    expect(
      plan.courseAliases.map(({ program, department, courseAlias }) => [program, department, courseAlias])
    ).toEqual([
      ["Programa A", "Departamento A", "ME0010 - Nombre A"],
      ["Programa B", "Departamento B", "ME0010 - Nombre B"]
    ]);
    expect(plan.issues.filter((issue) => issue.code === "STUDENT_DATA_CONFLICT")).toHaveLength(0);
    expect(plan.issues.find((issue) => issue.code === "DUPLICATE_ENROLLMENT_ROWS")?.affectedRows).toBe(2);
    expect(plan.students[0]).not.toHaveProperty("personalEmail");
    expect(plan.students[0]).not.toHaveProperty("phone");
  });

  it("leaves a group unassigned when valid teacher identities conflict without rejecting enrollment", async () => {
    const plan = await buildAcademicLoadPlan(
      records([
        record({ IdentificacionDocente: "TEACHER-A", EmailInstitucionalDocente: "a@example.test" }),
        record({
          Periodo: "20272",
          IdentificacionDocente: "TEACHER-B",
          EmailInstitucionalDocente: "b@example.test"
        })
      ])
    );
    expect(plan.acceptedRows).toBe(2);
    expect(plan.rejectedRows).toBe(0);
    expect(plan.groups).toHaveLength(2);
    expect(plan.groups.every((group) => group.teacherId === null)).toBe(true);
    expect(plan.enrollments).toHaveLength(2);
    expect(plan.issues.find((issue) => issue.code === "GROUP_TEACHER_CONFLICT")).toMatchObject({
      severity: "warning",
      affectedRows: 2
    });
  });

  it("rejects only rows without a period and accepts multiple periods for the same student and group", async () => {
    const plan = await buildAcademicLoadPlan(
      records([
        record({ Periodo: "" }),
        record({ Periodo: "20262" }),
        record({ Periodo: "20272", EstadoDeAsignatura: "Cancelada" })
      ])
    );
    expect(plan.periodId).toBeNull();
    expect(plan.periodIds).toEqual(["20262", "20272"]);
    expect(plan.acceptedRows).toBe(2);
    expect(plan.rejectedRows).toBe(1);
    expect(plan.enrollments.map(({ periodId, courseStatus }) => [periodId, courseStatus])).toEqual([
      ["20262", "matriculada"],
      ["20272", "cancelada"]
    ]);
    expect(plan.issues.some((issue) => issue.code === "MIXED_PERIODS")).toBe(false);
  });

  it("rejects conflicting duplicate enrollment states and accounts for both source rows", async () => {
    const plan = await buildAcademicLoadPlan(records([record(), record({ EstadoDeAsignatura: "Cancelada" })]));

    expect(plan.acceptedRows).toBe(0);
    expect(plan.rejectedRows).toBe(2);
    expect(plan.duplicateRows).toBe(0);
    expect(plan.enrollments).toHaveLength(0);
    expect(plan.rejectedEntities.enrollment).toBe(1);
    expect(plan.issues.find((issue) => issue.code === "ENROLLMENT_STATUS_CONFLICT")).toMatchObject({
      severity: "error",
      affectedRows: 2
    });
  });

  it("reports conflicting group source values without inventing a winner", async () => {
    const plan = await buildAcademicLoadPlan(
      records([record({ Horario: "Monday 08:00" }), record({ Horario: "Tuesday 09:00" })])
    );

    expect(plan.acceptedRows).toBe(2);
    expect(plan.rejectedRows).toBe(0);
    expect(plan.groups[0]?.schedule).toBe("Monday 08:00");
    expect(plan.issues.find((issue) => issue.code === "GROUP_METADATA_VARIATION")).toMatchObject({
      severity: "warning",
      affectedRows: 2
    });
  });

  it("keeps enrollment and group when a teacher's first email is invalid", async () => {
    const plan = await buildAcademicLoadPlan(records([record({ EmailInstitucionalDocente: "not-an-email" })]));
    expect(plan.acceptedRows).toBe(1);
    expect(plan.rejectedRows).toBe(0);
    expect(plan.teachers).toHaveLength(0);
    expect(plan.groups[0]?.teacherId).toBeNull();
    expect(plan.enrollments).toHaveLength(1);
    expect(plan.issues.find((issue) => issue.code === "TEACHER_EMAIL_INVALID")?.severity).toBe("warning");
  });

  it("ignores invalid first-occurrence student email without rejecting later enrollment data", async () => {
    const plan = await buildAcademicLoadPlan(
      records([
        record({ EmailInstitucional: "not-an-email" }),
        record({ EmailInstitucional: "valid@example.test", Grupo: "02", EstadoDeAsignatura: "Cancelada" })
      ])
    );
    expect(plan.acceptedRows).toBe(2);
    expect(plan.rejectedRows).toBe(0);
    expect(plan.students[0]?.institutionalEmail).toBe("");
    expect(plan.enrollments).toHaveLength(2);
    expect(plan.enrollments.some((enrollment) => enrollment.courseStatus === "cancelada")).toBe(true);
    expect(plan.issues.find((issue) => issue.code === "STUDENT_EMAIL_INVALID")?.severity).toBe("warning");
  });

  it("retains unassigned teacher snapshots without inventing a teacher identity", async () => {
    const plan = await buildAcademicLoadPlan(
      records([
        record({
          IdentificacionDocente: "",
          EmailInstitucionalDocente: "",
          NombresDeDocente: "Docente sin identificar",
          ApellidosDeDocente: ""
        })
      ])
    );
    expect(plan.teachers).toHaveLength(0);
    expect(plan.groups[0]).toMatchObject({
      teacherId: null,
      teacherFirstName: "Docente sin identificar"
    });
  });

  it("keeps a period-specific blank teacher assignment unassigned", async () => {
    const plan = await buildAcademicLoadPlan(
      records([
        record(),
        record({
          Periodo: "20272",
          IdentificacionDocente: "",
          EmailInstitucionalDocente: ""
        })
      ])
    );
    expect(plan.groups.map(({ periodId, teacherId }) => [periodId, teacherId])).toEqual([
      ["20262", "TEACHER-001"],
      ["20272", null]
    ]);
  });

  it("rejects database-conflicted groups and their enrollments as a pure domain transformation", async () => {
    const plan = await buildAcademicLoadPlan(
      records([
        record({ Identificacion: "STUDENT-A" }),
        record({ Identificacion: "STUDENT-B" }),
        record({ Grupo: "02", Identificacion: "STUDENT-C" })
      ])
    );

    const adjusted = rejectReferencedAcademicGroups(plan, [
      { periodId: "20262", groupId: "COURSE-001-01", sourceRows: 2, firstRowNumber: 2 }
    ]);

    expect(adjusted.acceptedRows).toBe(1);
    expect(adjusted.rejectedRows).toBe(2);
    expect(adjusted.groups.map(({ groupId }) => groupId)).toEqual(["COURSE-001-02"]);
    expect(adjusted.enrollments.map(({ studentId }) => studentId)).toEqual(["STUDENT-C"]);
    expect(adjusted.rejectedEntities).toMatchObject({ group: 1, enrollment: 2 });
    expect(adjusted.issues.at(-1)).toMatchObject({
      code: "GROUP_REFERENCED_BY_PROJECT",
      severity: "error",
      affectedRows: 2,
      rowNumber: 2
    });
  });

  it("builds summaries from domain plan values and typed comparison facts", async () => {
    const plan = await buildAcademicLoadPlan(
      records([record(), record({ Grupo: "02", EstadoDeAsignatura: "Cancelada" })])
    );
    const summary = buildAcademicLoadSummary(plan, {
      students: { seen: 1, created: 1, updated: 0 },
      teachers: { seen: 1, created: 0, updated: 0 },
      courses: { seen: 1, created: 0, updated: 0 },
      groups: { seen: 1, created: 0, updated: 0 },
      enrollments: { seen: 2, created: 1, updated: 1, cancelled: 1 },
      overrideDiscrepancies: 2,
      unreportedActiveEnrollments: 3
    });

    expect(summary).toMatchObject({
      sourceRows: 2,
      acceptedRows: 2,
      duplicateRows: 0,
      studentsCreated: 1,
      teachersUnchanged: 1,
      newEnrollments: 1,
      changedEnrollments: 1,
      cancelledEnrollments: 1,
      overrideDiscrepancies: 2,
      unreportedActiveEnrollments: 3
    });
  });

  it("normalizes a representative 54,969-row file within the two-minute processing budget", async () => {
    async function* largeFixture(): AsyncGenerator<InstitutionalCsvRecord> {
      for (let index = 0; index < 54_969; index += 1) {
        const student = index % 9_965;
        const group = index % 2_003;
        const course = Math.floor(group / 5);
        const courseCode = `COURSE-${String(course).padStart(3, "0")}`;
        const groupNumber = String((group % 5) + 1).padStart(2, "0");
        const teacherId = `TEACHER-${String(group % 18).padStart(2, "0")}`;
        yield record({
          CodigoEstudiante: `STU-${student}`,
          Identificacion: `STUDENT-${student}`,
          ApellidosDeEstudiante: `Last-${student}`,
          NombresDeEstudiante: `First-${student}`,
          EmailInstitucional: `student-${student}@example.test`,
          CodigoInterno: courseCode,
          Asignatura: `Course ${course}`,
          AsignaturaSinonimo: `${courseCode} - Course ${course}`,
          Grupo: groupNumber,
          Jornada: "Mañana",
          Horario: "Lunes 08:00",
          IdentificacionDocente: teacherId,
          ApellidosDeDocente: `Teacher-${group % 18}`,
          NombresDeDocente: `Name-${group % 18}`,
          EmailInstitucionalDocente: `${teacherId.toLowerCase()}@example.test`
        });
      }
    }
    const started = performance.now();
    const plan = await buildAcademicLoadPlan(largeFixture());
    const durationMs = performance.now() - started;
    expect(plan.sourceRows).toBe(54_969);
    expect(plan.periodId).toBe("20262");
    expect(plan.groups).toHaveLength(2_003);
    expect(plan.students).toHaveLength(9_965);
    expect(plan.teachers).toHaveLength(18);
    expect(plan.rejectedRows).toBe(0);
    expect(durationMs).toBeLessThan(120_000);
  });
});

const databaseUrl = process.env.CNTXT_IMPORT_TEST_DATABASE_URL;
if (databaseUrl) {
  assertDedicatedDatabaseUrl(databaseUrl, "test", [process.env.DATABASE_URL, process.env.AUTH_TEST_DATABASE_URL]);
}
const describeWithDatabase = databaseUrl ? describe : describe.skip;

describeWithDatabase("academic load PostgreSQL integration", () => {
  if (!databaseUrl) return;
  const pool = new Pool({ connectionString: databaseUrl, max: Number(process.env.DATABASE_POOL_MAX ?? "10") });
  const migrationPool = new Pool({ connectionString: databaseUrl });
  const runId = randomUUID().replaceAll("-", "");
  const env = {
    PG_POOL: pool,
    ALLOWED_ORIGIN: "http://localhost",
    PERIODO_MATRICULAS: "",
    PERIODO_OPERATIVO: ""
  } as BackendEnv;
  const authorization: SiteAuthorizationPort = {
    hasPermission: async () => true,
    isAdministrator: async () => true
  };
  const importRepository = new PostgresAcademicImportRepository(env);
  const activeImportLease = new PostgresActiveImportLease(databaseUrl);
  const importService = new AcademicImportService(importRepository, authorization, activeImportLease);
  const actorId = `load-test-${runId}`;
  const periodId = `CNTXT-LOAD-TEST-${runId}`;
  const secondPeriodId = `${periodId}-NEXT`;
  const courseCode = `COURSE-LOAD-${runId}`;
  const teacherId = `TEACHER-LOAD-${runId}`;
  const studentIds = [`STUDENT-LOAD-${runId}-1`, `STUDENT-LOAD-${runId}-2`];
  const accountId = `ACCOUNT-LOAD-${runId}`;
  const loadIds: string[] = [];

  beforeAll(async () => {
    const [migrationIdentity, runtimeIdentity] = await Promise.all([
      migrationPool.query<{ database: string; user: string }>(
        "SELECT current_database() AS database, current_user AS user"
      ),
      pool.query<{ database: string; user: string }>("SELECT current_database() AS database, current_user AS user")
    ]);
    if (
      migrationIdentity.rows[0]?.database !== runtimeIdentity.rows[0]?.database ||
      migrationIdentity.rows[0]?.user !== runtimeIdentity.rows[0]?.user
    ) {
      throw new Error("Academic load migration and runtime connections must use the same test database account.");
    }
    const schema = await migrationPool.query<{
      has_students: boolean;
      has_loads: boolean;
      has_course_aliases: boolean;
    }>(`
      SELECT to_regclass('cntxt.students') IS NOT NULL AS has_students,
        to_regclass('cntxt.academic_loads') IS NOT NULL AS has_loads,
        to_regclass('cntxt.course_aliases') IS NOT NULL AS has_course_aliases
    `);
    if (!schema.rows[0]?.has_students || !schema.rows[0]?.has_loads || !schema.rows[0]?.has_course_aliases) {
      if (!schema.rows[0]?.has_students) await migrationPool.query("CREATE SCHEMA IF NOT EXISTS cntxt");
      const versions = !schema.rows[0]?.has_students
        ? Array.from({ length: 14 }, (_, index) => index + 1)
        : !schema.rows[0]?.has_loads
          ? [13, 14]
          : [14];
      for (const version of versions) {
        const number = String(version).padStart(3, "0");
        const name =
          version === 1
            ? "initial"
            : version === 2
              ? "teacher_email_default"
              : version === 3
                ? "unassigned_teacher_groups"
                : version === 4
                  ? "curriculum_hierarchy"
                  : version === 5
                    ? "explicit_entity_column_names"
                    : version === 6
                      ? "institutional_teacher_email"
                      : version === 7
                        ? "project_drafts"
                        : version === 8
                          ? "academic_imports"
                          : version === 9
                            ? "installation_auth_settings"
                            : version === 10
                              ? "institutional_student_email"
                              : version === 11
                                ? "institutional_student_email_staging"
                                : version === 12
                                  ? "academic_import_progress"
                                  : version === 13
                                    ? "academic_load_pipeline"
                                    : "course_program_aliases";
        const sql = await readFile(new URL(`../src/db/migrations/${number}_${name}.sql`, import.meta.url), "utf8");
        await migrationPool.query(sql);
      }
    }
    env.PERIODO_MATRICULAS = periodId;
    env.PERIODO_OPERATIVO = periodId;
  });

  afterEach(async () => {
    if (loadIds.length > 0) {
      await pool.query("DELETE FROM cntxt.academic_loads WHERE load_id = ANY($1::uuid[])", [loadIds.splice(0)]);
    }
    await pool.query("DELETE FROM cntxt.site_user_roles WHERE auth_user_id = $1", [accountId]);
    await pool.query('DELETE FROM cntxt."user" WHERE id = $1', [accountId]);
    await pool.query("DELETE FROM cntxt.academic_admin_audit WHERE actor_user_id = $1", [actorId]);
    await pool.query("DELETE FROM cntxt.project_drafts WHERE enrollment_period_id = ANY($1::text[])", [
      [periodId, secondPeriodId]
    ]);
    await pool.query("DELETE FROM cntxt.classroom_projects WHERE enrollment_period_id = ANY($1::text[])", [
      [periodId, secondPeriodId]
    ]);
    await pool.query(
      "DELETE FROM cntxt.academic_overrides WHERE entity_id = ANY($1::text[]) OR related_id = ANY($1::text[])",
      [[courseCode, teacherId, `${courseCode}-01`, ...studentIds]]
    );
    await pool.query("DELETE FROM cntxt.enrollments WHERE period_id = ANY($1::text[])", [[periodId, secondPeriodId]]);
    await pool.query("DELETE FROM cntxt.academic_groups WHERE period_id = ANY($1::text[])", [
      [periodId, secondPeriodId]
    ]);
    await pool.query("DELETE FROM cntxt.courses WHERE course_code = $1", [courseCode]);
    await pool.query("DELETE FROM cntxt.teachers WHERE teacher_id = $1", [teacherId]);
    await pool.query("DELETE FROM cntxt.students WHERE student_id = ANY($1::text[])", [studentIds]);
    await pool.query("DELETE FROM cntxt.periods WHERE period_id = ANY($1::text[])", [[periodId, secondPeriodId]]);
  });

  afterAll(async () => {
    await pool.end();
    await migrationPool.end();
  });

  const fixture = (studentId: string, changes: Partial<InstitutionalCsvRecord> = {}): InstitutionalCsvRecord =>
    record({
      Periodo: periodId,
      CodigoInterno: courseCode,
      AsignaturaSinonimo: `${courseCode} - Course`,
      IdentificacionDocente: teacherId,
      EmailInstitucionalDocente: `${teacherId.toLowerCase()}@example.test`,
      Identificacion: studentId,
      ...changes
    });

  const prepare = async (rows: InstitutionalCsvRecord[]) => {
    const fileHash = createHash("sha256").update(JSON.stringify(rows)).digest("hex");
    const load = await importService.prepare(actorId, records(rows), fileHash);
    loadIds.push(load.importId);
    return load;
  };

  it("reports source/account discrepancies without changing account identity or assigned roles", async () => {
    const accountEmail = `teacher-load-${runId}@example.test`;
    const sourceEmail = `updated-teacher-load-${runId}@example.test`;
    await pool.query(
      `INSERT INTO cntxt."user" (id, name, email, "emailVerified", image, "createdAt", "updatedAt")
       VALUES ($1, 'Canonical Account Name', $2, true, NULL, now(), now())`,
      [accountId, accountEmail]
    );
    await pool.query(
      `INSERT INTO cntxt.site_user_roles (auth_user_id, role_code, granted_by)
       VALUES ($1, 'teacher', $2)`,
      [accountId, actorId]
    );
    await pool.query(
      `INSERT INTO cntxt.teachers
        (teacher_id, teacher_email_institutional, teacher_first_name, teacher_last_name, active)
       VALUES ($1, $2, 'Original', 'Source Name', true)`,
      [teacherId, accountEmail]
    );

    const load = await prepare([
      fixture(studentIds[0] ?? "", {
        NombresDeDocente: "CSV",
        ApellidosDeDocente: "Name",
        EmailInstitucionalDocente: sourceEmail
      })
    ]);
    const discrepancies = await importService.rows(actorId, load.importId, "discrepancies");
    expect(discrepancies.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          entityType: "teacher",
          entityId: teacherId,
          field: "account_name",
          sourceValue: "CSV Name",
          effectiveValue: "Canonical Account Name"
        }),
        expect.objectContaining({
          entityType: "teacher",
          entityId: teacherId,
          field: "account_email",
          sourceValue: sourceEmail,
          effectiveValue: accountEmail
        })
      ])
    );

    await importService.apply(actorId, load.importId, true);

    const account = await pool.query<{ name: string; email: string }>(
      'SELECT name, email FROM cntxt."user" WHERE id = $1',
      [accountId]
    );
    const roles = await pool.query<{ role_code: string }>(
      "SELECT role_code FROM cntxt.site_user_roles WHERE auth_user_id = $1",
      [accountId]
    );
    const teacher = await pool.query<{ teacher_first_name: string; teacher_last_name: string; email: string }>(
      "SELECT teacher_first_name, teacher_last_name, teacher_email_institutional AS email FROM cntxt.teachers WHERE teacher_id = $1",
      [teacherId]
    );
    expect(account.rows[0]).toEqual({ name: "Canonical Account Name", email: accountEmail });
    expect(roles.rows).toEqual([{ role_code: "teacher" }]);
    expect(teacher.rows[0]).toEqual({ teacher_first_name: "CSV", teacher_last_name: "Name", email: sourceEmail });
  });

  it("prepares separate imports concurrently with a single-connection application pool", async () => {
    const [first, second] = await Promise.all([
      prepare([fixture(`${studentIds[0]}-PARALLEL-A`)]),
      prepare([fixture(`${studentIds[1]}-PARALLEL-B`)])
    ]);

    expect(first.status).toBe("ready");
    expect(second.status).toBe("ready");
    expect(first.importId).not.toBe(second.importId);
  });

  it("holds shared leases concurrently until each import ends and rejects work during exclusive shutdown", async () => {
    const makeGate = () => {
      let release: (() => void) | undefined;
      const promise = new Promise<void>((resolve) => {
        release = resolve;
      });
      return { promise, release: () => release?.() };
    };
    const firstStarted = makeGate();
    const secondStarted = makeGate();
    const finishFirst = makeGate();
    const finishSecond = makeGate();
    const first = activeImportLease.withActiveImportLease(async () => {
      firstStarted.release();
      await finishFirst.promise;
    });
    const probe = await pool.connect();
    let second: Promise<void> | undefined;

    try {
      await firstStarted.promise;
      second = activeImportLease.withActiveImportLease(async () => {
        secondStarted.release();
        await finishSecond.promise;
      });
      await secondStarted.promise;

      const activeLock = await probe.query<{ acquired: boolean }>(
        "SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS acquired",
        [ACTIVE_IMPORT_LEASE_NAME]
      );
      expect(activeLock.rows[0]?.acquired).toBe(false);

      finishFirst.release();
      await first;
      const remainingLock = await probe.query<{ acquired: boolean }>(
        "SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS acquired",
        ["cntxt-academic-import-processing"]
      );
      expect(remainingLock.rows[0]?.acquired).toBe(false);

      finishSecond.release();
      await second;
      const availableLock = await probe.query<{ acquired: boolean }>(
        "SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS acquired",
        ["cntxt-academic-import-processing"]
      );
      expect(availableLock.rows[0]?.acquired).toBe(true);
      await probe.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [ACTIVE_IMPORT_LEASE_NAME]);

      await activeImportLease.withExclusiveImportLease(async () => {
        await expect(activeImportLease.withActiveImportLease(async () => undefined)).rejects.toMatchObject({
          code: "IMPORT_SHUTDOWN_IN_PROGRESS"
        } satisfies Partial<ApplicationError>);
      });
    } finally {
      finishFirst.release();
      finishSecond.release();
      await Promise.allSettled([first, ...(second ? [second] : [])]);
      probe.release();
    }
  });

  it("reconciles stale parsing rows without treating their status as a live lease", async () => {
    const importId = await importRepository.create(createHash("sha256").update("stale-import").digest("hex"), actorId);
    loadIds.push(importId);
    await importRepository.updateProgress(importId, "normalizing", 7);

    await expect(importService.recoverInterrupted()).resolves.toBe(1);
    await expect(importService.get(actorId, importId)).resolves.toMatchObject({
      status: "failed",
      sourceRows: 7,
      progressRows: 7,
      progressPhase: "failed",
      failureReason: "Import processing was interrupted by API shutdown."
    });
  });

  it("releases a session lease when its PostgreSQL connection terminates", async () => {
    const interruptedSession = new Client({ connectionString: databaseUrl });
    await interruptedSession.connect();
    await interruptedSession.query("SELECT pg_advisory_lock_shared(hashtextextended($1, 0))", [
      "cntxt-academic-import-processing"
    ]);
    await interruptedSession.end();

    await expect(activeImportLease.withExclusiveImportLease(async () => "quiescent")).resolves.toBe("quiescent");
  });

  it("releases active import leases after both successful and failed operations", async () => {
    const probe = new Client({ connectionString: databaseUrl });
    await probe.connect();
    const confirmAvailableAndRelease = async () => {
      const result = await probe.query<{ acquired: boolean }>(
        "SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS acquired",
        ["cntxt-academic-import-processing"]
      );
      expect(result.rows[0]?.acquired).toBe(true);
      await probe.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", ["cntxt-academic-import-processing"]);
    };

    try {
      await expect(activeImportLease.withActiveImportLease(async () => "complete")).resolves.toBe("complete");
      await confirmAvailableAndRelease();

      const failure = new Error("synthetic import failure");
      await expect(activeImportLease.withActiveImportLease(async () => Promise.reject(failure))).rejects.toBe(failure);
      await confirmAvailableAndRelease();
    } finally {
      await probe.end();
    }
  });

  it("acquires the PostgreSQL shutdown lock and holds it until signalled", async () => {
    const probe = new Client({ connectionString: databaseUrl });
    await probe.connect();
    const helper = startShutdownLockProcess(databaseUrl);
    try {
      await helper.waitForLine("LOCKED");
      const unavailable = await probe.query<{ acquired: boolean }>(
        "SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS acquired",
        [ACTIVE_IMPORT_LEASE_NAME]
      );
      expect(unavailable.rows[0]?.acquired).toBe(false);

      helper.child.kill("SIGTERM");
      await expect(helper.waitForExit()).resolves.toMatchObject({ code: 0 });
    } finally {
      await helper.stop();
      await probe.end();
    }
  });

  it("reports BUSY when another PostgreSQL session holds the shutdown lock", async () => {
    const probe = new Client({ connectionString: databaseUrl });
    await probe.connect();
    await probe.query("SELECT pg_advisory_lock(hashtextextended($1, 0))", [ACTIVE_IMPORT_LEASE_NAME]);

    const helper = startShutdownLockProcess(databaseUrl);
    try {
      await helper.waitForLine("BUSY");
      await expect(helper.waitForExit()).resolves.toMatchObject({ code: 1 });
    } finally {
      await helper.stop();
      await probe.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [ACTIVE_IMPORT_LEASE_NAME]);
      await probe.end();
    }
  });

  it("releases the PostgreSQL shutdown lock on SIGTERM", async () => {
    const probe = new Client({ connectionString: databaseUrl });
    await probe.connect();
    const helper = startShutdownLockProcess(databaseUrl);
    try {
      await helper.waitForLine("LOCKED");
      helper.child.kill("SIGTERM");
      await expect(helper.waitForExit()).resolves.toMatchObject({ code: 0 });

      const available = await probe.query<{ acquired: boolean }>(
        "SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS acquired",
        [ACTIVE_IMPORT_LEASE_NAME]
      );
      expect(available.rows[0]?.acquired).toBe(true);
      await probe.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [ACTIVE_IMPORT_LEASE_NAME]);
    } finally {
      await helper.stop();
      await probe.end();
    }
  });
  it("does not serialize separate imports behind a global or another import's advisory lock", async () => {
    const repository = new PostgresAcademicImportRepository(env);
    const importId = await repository.create(createHash("sha256").update("lock-scope").digest("hex"), actorId);
    loadIds.push(importId);
    const plan = await buildAcademicLoadPlan(records([fixture(studentIds[0] ?? "CNTXT-TEST-STUDENT")]));
    const otherImportId = randomUUID();
    const blocker = await pool.connect();
    const lockTimeoutPool = new Pool({
      connectionString: databaseUrl,
      options: "-c lock_timeout=1500ms"
    });
    const previousPool = env.PG_POOL;

    try {
      await blocker.query("BEGIN");
      await blocker.query("SELECT pg_advisory_xact_lock(hashtextextended($1 || $2, 0))", [
        "cntxt-academic-import:",
        otherImportId
      ]);
      env.PG_POOL = lockTimeoutPool;
      await repository.stagePlan(importId, plan);
    } finally {
      try {
        await blocker.query("ROLLBACK");
      } finally {
        blocker.release();
        env.PG_POOL = previousPool;
        await lockTimeoutPool.end();
      }
    }
  });

  it("serializes conflicting staging operations on the same import and releases the lock after rollback", async () => {
    const repository = new PostgresAcademicImportRepository(env);
    const importId = await repository.create(createHash("sha256").update("same-import-lock").digest("hex"), actorId);
    loadIds.push(importId);
    const plan = await buildAcademicLoadPlan(records([fixture(studentIds[0] ?? "CNTXT-TEST-STUDENT")]));
    const blocker = await pool.connect();
    const lockTimeoutPool = new Pool({
      connectionString: databaseUrl,
      options: "-c lock_timeout=500ms"
    });
    const previousPool = env.PG_POOL;

    try {
      await blocker.query("BEGIN");
      await blocker.query("SELECT pg_advisory_xact_lock(hashtextextended($1 || $2, 0))", [
        "cntxt-academic-import:",
        importId
      ]);
      env.PG_POOL = lockTimeoutPool;
      await expect(repository.stagePlan(importId, plan)).rejects.toMatchObject({ code: "55P03" });
    } finally {
      try {
        await blocker.query("ROLLBACK");
      } finally {
        blocker.release();
        env.PG_POOL = previousPool;
        await lockTimeoutPool.end();
      }
    }

    await repository.stagePlan(importId, plan);
  });

  it("protects project- and draft-referenced group identities during preparation", async () => {
    const projectGroupId = `${courseCode}-01`;
    const draftGroupId = `${courseCode}-02`;
    await pool.query("INSERT INTO cntxt.periods (period_id) VALUES ($1)", [periodId]);
    await pool.query(
      `
      INSERT INTO cntxt.teachers
        (teacher_id, teacher_email_institutional, teacher_first_name, teacher_last_name)
      VALUES ($1, $2, 'Luis', 'Gómez')
    `,
      [teacherId, `${teacherId.toLowerCase()}@example.test`]
    );
    await pool.query(
      `
      INSERT INTO cntxt.courses (course_code, internal_code, course_name, course_alias)
      VALUES ($1, $1, 'Course', 'Course')
    `,
      [courseCode]
    );
    await pool.query(
      `
      INSERT INTO cntxt.academic_groups
        (period_id, group_id, course_code, teacher_id, group_number,
         teacher_email_institutional_snapshot, schedule, shift)
      VALUES ($1, $2, $3, $4, '99', '', 'Old schedule', 'Mañana'),
        ($1, $5, $3, $4, '98', '', 'Old schedule', 'Mañana')
    `,
      [periodId, projectGroupId, courseCode, teacherId, draftGroupId]
    );
    await pool.query(
      `
      INSERT INTO cntxt.catalog_items (category, item_id, catalog_item_name)
      VALUES ('sample_modality', $1, 'Synthetic sample')
    `,
      [`${courseCode}-SAMPLE`]
    );
    await pool.query(
      `
      INSERT INTO cntxt.classroom_projects (
        project_id, period_id, enrollment_period_id, group_id, course_code, teacher_id, group_number,
        teacher_email_institutional_snapshot, course_name_snapshot, data_authorized, data_authorized_at,
        project_title, project_statement, sample_modality_category, sample_modality_id, sample_modality_detail
      ) VALUES ($1, $2, $2, $3, $4, $5, '99', '', 'Course', true, now(),
        'Synthetic project', 'Synthetic statement', 'sample_modality', $6, 'Synthetic detail')
    `,
      [`${periodId}-PROJECT-REFERENCE`, periodId, projectGroupId, courseCode, teacherId, `${courseCode}-SAMPLE`]
    );
    await pool.query(
      `
      INSERT INTO cntxt.project_drafts
        (project_id, period_id, enrollment_period_id, group_id, course_code, teacher_id, group_number, payload)
      VALUES ($1, $2, $2, $3, $4, $5, '98', '{}'::jsonb)
    `,
      [`${periodId}-DRAFT-REFERENCE`, periodId, draftGroupId, courseCode, teacherId]
    );

    const load = await prepare([
      fixture(studentIds[0] ?? "", { Grupo: "01" }),
      fixture(studentIds[1] ?? "", { Grupo: "02" })
    ]);

    expect(load.status).toBe("invalid");
    expect(load.summary).toMatchObject({
      acceptedRows: 0,
      rejectedRows: 2,
      groupsRejected: 2,
      enrollmentsRejected: 2
    });
    const [issues, staged] = await Promise.all([
      importService.rows(actorId, load.importId, "errors"),
      pool.query<{ groups: string; enrollments: string }>(
        `
        SELECT
          (SELECT count(*)::text FROM cntxt.academic_load_groups WHERE load_id = $1) AS groups,
          (SELECT count(*)::text FROM cntxt.academic_load_enrollments WHERE load_id = $1) AS enrollments
      `,
        [load.importId]
      )
    ]);
    expect(issues.total).toBe(2);
    expect(issues.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ issues: [expect.objectContaining({ code: "GROUP_REFERENCED_BY_PROJECT" })] }),
        expect.objectContaining({ issues: [expect.objectContaining({ code: "GROUP_REFERENCED_BY_PROJECT" })] })
      ])
    );
    expect(staged.rows[0]).toEqual({ groups: "0", enrollments: "0" });
  });

  it("applies a matching preview and still detects changes before confirmation", async () => {
    const initial = await prepare([fixture(studentIds[0] ?? "")]);
    expect(initial.status).toBe("ready");
    const staged = await pool.query<{ staging_rows: string; canonical_rows: string }>(
      `
      SELECT
        (SELECT count(*)::text FROM cntxt.academic_load_students WHERE load_id = $1) AS staging_rows,
        (SELECT count(*)::text FROM cntxt.students WHERE student_id = $2) AS canonical_rows
    `,
      [initial.importId, studentIds[0]]
    );
    expect(staged.rows[0]).toEqual({ staging_rows: "1", canonical_rows: "0" });

    const initialApply = await importService.apply(actorId, initial.importId, true);
    expect(initialApply.import).toMatchObject({ status: "applied", appliedAt: expect.any(String) });
    const applicationAudit = await pool.query<{ count: string }>(
      `
      SELECT count(*)::text AS count FROM cntxt.academic_admin_audit
      WHERE actor_user_id = $1 AND action = 'apply' AND entity_key->>'loadId' = $2
    `,
      [actorId, initial.importId]
    );
    expect(applicationAudit.rows[0]?.count).toBe("1");

    const concurrent = await prepare([fixture(studentIds[0] ?? "", { NombresDeEstudiante: "Updated source name" })]);
    expect(concurrent.status).toBe("ready");
    await pool.query("UPDATE cntxt.students SET student_first_name = 'Concurrent change' WHERE student_id = $1", [
      studentIds[0]
    ]);
    await expect(importService.apply(actorId, concurrent.importId, true)).rejects.toMatchObject({
      code: "IMPORT_PREVIEW_STALE"
    });

    await importService.refreshPreview(actorId, concurrent.importId);
    const refreshedApply = await importService.apply(actorId, concurrent.importId, true);
    expect(refreshedApply.import).toMatchObject({ status: "applied", appliedAt: expect.any(String) });
  });

  it("applies accepted rows across periods and leaves the row without a period rejected", async () => {
    const load = await prepare([
      fixture(studentIds[0] ?? "", {
        Programa: "Program A",
        Departamento: "Department A",
        AsignaturaSinonimo: `${courseCode} - Alias A`
      }),
      fixture(studentIds[0] ?? "", {
        Periodo: secondPeriodId,
        Programa: "Program B",
        Departamento: "Department B",
        AsignaturaSinonimo: `${courseCode} - Alias B`
      }),
      fixture(studentIds[1] ?? "", { Periodo: "" })
    ]);
    expect(load.status).toBe("ready");
    expect(load.errorRows).toBe(1);
    expect(load.summary).toMatchObject({
      acceptedRows: 2,
      rejectedRows: 1,
      periods: [periodId, secondPeriodId],
      studentsCreated: 1,
      groupsCreated: 2,
      newEnrollments: 2
    });

    await importService.apply(actorId, load.importId, true);
    const [periods, enrollments, aliases] = await Promise.all([
      pool.query("SELECT period_id FROM cntxt.periods WHERE period_id = ANY($1::text[])", [[periodId, secondPeriodId]]),
      pool.query("SELECT period_id FROM cntxt.enrollments WHERE student_id = $1 AND period_id = ANY($2::text[])", [
        studentIds[0],
        [periodId, secondPeriodId]
      ]),
      pool.query(
        "SELECT program, department, course_alias FROM cntxt.course_aliases WHERE course_code = $1 ORDER BY program",
        [courseCode]
      )
    ]);
    expect(periods.rowCount).toBe(2);
    expect(enrollments.rowCount).toBe(2);
    expect(aliases.rows).toEqual([
      { program: "Program A", department: "Department A", course_alias: `${courseCode} - Alias A` },
      { program: "Program B", department: "Department B", course_alias: `${courseCode} - Alias B` }
    ]);
  });

  it("applies in stages, preserves local corrections, retains omitted enrollments, and handles explicit cancellation idempotently", async () => {
    const first = await prepare([
      fixture(studentIds[0] ?? "", { CodigoEstudiante: "CODE-1" }),
      fixture(studentIds[1] ?? "", { CodigoEstudiante: "CODE-2", NombresDeEstudiante: "Other" })
    ]);
    expect(first.status).toBe("ready");
    expect(first.summary).toMatchObject({
      studentsCreated: 2,
      teachersCreated: 1,
      groupsCreated: 1,
      newEnrollments: 2
    });
    await importService.apply(actorId, first.importId, true);

    await pool.query(
      `
      INSERT INTO cntxt.academic_overrides
        (entity_type, period_id, entity_id, related_id, field_name, override_value, updated_by)
      VALUES ('student', '', $1, '', 'first_name', 'Local correction', $2)
    `,
      [studentIds[0], actorId]
    );
    await pool.query(
      `
      INSERT INTO cntxt.academic_overrides
        (entity_type, period_id, entity_id, related_id, field_name, override_value, updated_by)
      VALUES ('student', '', $1, '', 'institutional_email', 'local@example.test', $2)
    `,
      [studentIds[0], actorId]
    );
    await pool.query(
      `
      INSERT INTO cntxt.academic_overrides
        (entity_type, period_id, entity_id, related_id, field_name, override_value, updated_by)
      VALUES ('group', $1, $2, '', 'schedule', 'Horario local', $3)
    `,
      [periodId, `${courseCode}-01`, actorId]
    );
    const second = await prepare([
      fixture(studentIds[0] ?? "", {
        CodigoEstudiante: "CODE-1",
        NombresDeEstudiante: "Updated source",
        EstadoDeAsignatura: "Cancelada"
      })
    ]);
    expect(second.status).toBe("ready");
    expect(second.summary).toMatchObject({
      studentsUpdated: 1,
      cancelledEnrollments: 1,
      unreportedActiveEnrollments: 1,
      overrideDiscrepancies: 3
    });
    expect((await importService.rows(actorId, second.importId, "discrepancies")).total).toBe(3);
    await pool.query("UPDATE cntxt.students SET student_first_name = 'Concurrent change' WHERE student_id = $1", [
      studentIds[0]
    ]);
    await expect(importService.apply(actorId, second.importId, true)).rejects.toMatchObject({
      code: "IMPORT_PREVIEW_STALE"
    });
    await importService.refreshPreview(actorId, second.importId);
    await importService.apply(actorId, second.importId, true);

    const state = await pool.query<{
      student_first_name: string;
      student_code: string;
      override_value: string;
      schedule: string;
      first_active: boolean;
      second_active: boolean;
    }>(
      `
      SELECT s.student_first_name, s.student_code, o.override_value,
        coalesce(group_schedule_override.override_value, g.schedule) AS schedule,
        first_enrollment.active AS first_active, second_enrollment.active AS second_active
      FROM cntxt.students s
      JOIN cntxt.academic_overrides o ON o.entity_type = 'student' AND o.entity_id = s.student_id
        AND o.field_name = 'first_name'
      JOIN cntxt.academic_groups g ON g.period_id = $2 AND g.group_id = $4
      LEFT JOIN cntxt.academic_overrides group_schedule_override ON group_schedule_override.entity_type = 'group'
        AND group_schedule_override.period_id = g.period_id AND group_schedule_override.entity_id = g.group_id
        AND group_schedule_override.field_name = 'schedule'
      JOIN cntxt.enrollments first_enrollment ON first_enrollment.student_id = s.student_id
        AND first_enrollment.period_id = $2
      JOIN cntxt.enrollments second_enrollment ON second_enrollment.student_id = $3
        AND second_enrollment.period_id = $2
      WHERE s.student_id = $1
    `,
      [studentIds[0], periodId, studentIds[1], `${courseCode}-01`]
    );
    expect(state.rows[0]).toMatchObject({
      student_first_name: "Updated source",
      student_code: "CODE-1",
      override_value: "Local correction",
      schedule: "Horario local",
      first_active: false,
      second_active: true
    });

    const repeat = await prepare([
      fixture(studentIds[0] ?? "", {
        CodigoEstudiante: "CODE-1",
        NombresDeEstudiante: "Updated source",
        EstadoDeAsignatura: "Cancelada"
      })
    ]);
    expect(repeat.summary).toMatchObject({
      studentsCreated: 0,
      studentsUpdated: 0,
      studentsUnchanged: 1,
      newEnrollments: 0,
      changedEnrollments: 0,
      unchangedEnrollments: 1
    });
    const repeatedApply = await importService.apply(actorId, repeat.importId, true);
    expect(Object.values(repeatedApply.written).every((count) => count === 0)).toBe(true);
    await importService.delete(actorId, repeat.importId);
    const deletionAudit = await pool.query<{ actor_user_id: string; load_id: string }>(
      `
      SELECT actor_user_id, entity_key->>'loadId' AS load_id
      FROM cntxt.academic_admin_audit
      WHERE action = 'delete' AND entity_key->>'loadId' = $1
    `,
      [repeat.importId]
    );
    expect(deletionAudit.rows).toEqual([{ actor_user_id: actorId, load_id: repeat.importId }]);
  });

  it("rolls back all canonical writes and audit/status changes when a write fails", async () => {
    const failingStudentId = `${studentIds[0]}-ROLLBACK`;
    const load = await prepare([fixture(failingStudentId)]);
    const constraint = `load_import_${runId}`;
    await pool.query(
      `ALTER TABLE cntxt.enrollments ADD CONSTRAINT "${constraint}" CHECK (student_id <> '${failingStudentId}')`
    );
    try {
      await expect(importService.apply(actorId, load.importId, true)).rejects.toMatchObject({ code: "23514" });
    } finally {
      await pool.query(`ALTER TABLE cntxt.enrollments DROP CONSTRAINT "${constraint}"`);
    }

    const state = await pool.query<{
      status: string;
      students: string;
      teachers: string;
      courses: string;
      groups: string;
      enrollments: string;
      audit: string;
    }>(
      `
      SELECT l.status,
        (SELECT count(*)::text FROM cntxt.students WHERE student_id = $2) AS students,
        (SELECT count(*)::text FROM cntxt.teachers WHERE teacher_id = $3) AS teachers,
        (SELECT count(*)::text FROM cntxt.courses WHERE course_code = $4) AS courses,
        (SELECT count(*)::text FROM cntxt.academic_groups WHERE period_id = $5 AND group_id = $6) AS groups,
        (SELECT count(*)::text FROM cntxt.enrollments WHERE period_id = $5 AND student_id = $2) AS enrollments,
        (SELECT count(*)::text FROM cntxt.academic_admin_audit
          WHERE action = 'apply' AND entity_key->>'loadId' = l.load_id::text) AS audit
      FROM cntxt.academic_loads l WHERE l.load_id = $1
    `,
      [load.importId, failingStudentId, teacherId, courseCode, periodId, `${courseCode}-01`]
    );
    expect(state.rows[0]).toEqual({
      status: "ready",
      students: "0",
      teachers: "0",
      courses: "0",
      groups: "0",
      enrollments: "0",
      audit: "0"
    });

    const lockProbe = await pool.connect();
    try {
      const locks = await lockProbe.query<{ import_lock: boolean; apply_lock: boolean }>(
        `
        SELECT
          pg_try_advisory_lock(hashtextextended($1 || $2, 0)) AS import_lock,
          pg_try_advisory_lock(hashtextextended($3, 0)) AS apply_lock
      `,
        ["cntxt-academic-import:", load.importId, "cntxt-academic-import-apply"]
      );
      expect(locks.rows[0]).toEqual({ import_lock: true, apply_lock: true });
      await lockProbe.query("SELECT pg_advisory_unlock(hashtextextended($1 || $2, 0))", [
        "cntxt-academic-import:",
        load.importId
      ]);
      await lockProbe.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", ["cntxt-academic-import-apply"]);
    } finally {
      lockProbe.release();
    }
  });

  it("serializes concurrent application so only one transaction applies and audits the import", async () => {
    const load = await prepare([fixture(`${studentIds[0]}-CONCURRENT`)]);
    const outcomes = await Promise.allSettled([
      importService.apply(actorId, load.importId, true),
      importService.apply(actorId, load.importId, true)
    ]);

    expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
    expect(outcomes.filter((outcome) => outcome.status === "rejected")).toHaveLength(1);
    expect((await importService.get(actorId, load.importId)).status).toBe("applied");
    const audit = await pool.query<{ count: string }>(
      `
      SELECT count(*)::text AS count FROM cntxt.academic_admin_audit
      WHERE action = 'apply' AND entity_key->>'loadId' = $1
    `,
      [load.importId]
    );
    expect(audit.rows[0]?.count).toBe("1");
  });

  it("serializes canonical writes across distinct imports without serializing their preparation", async () => {
    const sharedStudentId = `${studentIds[0]}-CROSS-IMPORT`;
    const first = await prepare([fixture(sharedStudentId, { NombresDeEstudiante: "First" })]);
    const second = await prepare([fixture(sharedStudentId, { NombresDeEstudiante: "Second" })]);
    expect(first.importId).not.toBe(second.importId);

    const outcomes = await Promise.allSettled([
      importService.apply(actorId, first.importId, true),
      importService.apply(actorId, second.importId, true)
    ]);
    expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
    expect(outcomes.filter((outcome) => outcome.status === "rejected")).toHaveLength(1);

    const canonical = await pool.query<{ student_count: string; audit_count: string }>(
      `
      SELECT
        (SELECT count(*)::text FROM cntxt.students WHERE student_id = $1) AS student_count,
        (SELECT count(*)::text FROM cntxt.academic_admin_audit
          WHERE action = 'apply' AND entity_key->>'loadId' = ANY($2::text[])) AS audit_count
    `,
      [sharedStudentId, [first.importId, second.importId]]
    );
    expect(canonical.rows[0]).toEqual({ student_count: "1", audit_count: "1" });
  });
});
