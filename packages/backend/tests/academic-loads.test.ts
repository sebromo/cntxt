import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { BackendEnv } from "../src/env";
import { buildAcademicLoadPlan, type InstitutionalCsvRecord } from "../src/academic-loads/plan";
import {
  applyAcademicImport,
  deleteAcademicImport,
  prepareAcademicImport,
  refreshAcademicImportPreview
} from "../src/academic-loads/service";
import { assertDedicatedDatabaseUrl, assertSameDatabaseDifferentRoles } from "../../../apps/api/src/database-safety";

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
const migrationDatabaseUrl = process.env.CNTXT_IMPORT_TEST_MIGRATION_DATABASE_URL;
if (databaseUrl && !migrationDatabaseUrl) {
  throw new Error("CNTXT_IMPORT_TEST_MIGRATION_DATABASE_URL is required with a separate migration role.");
}
if (migrationDatabaseUrl && !databaseUrl) {
  throw new Error("CNTXT_IMPORT_TEST_DATABASE_URL is required with its separate migration-role URL.");
}
if (databaseUrl && migrationDatabaseUrl) {
  assertSameDatabaseDifferentRoles(migrationDatabaseUrl, databaseUrl);
  assertDedicatedDatabaseUrl(databaseUrl, "test", [process.env.DATABASE_URL, process.env.AUTH_TEST_DATABASE_URL]);
  assertDedicatedDatabaseUrl(migrationDatabaseUrl, "test", [
    process.env.DATABASE_URL,
    process.env.AUTH_TEST_DATABASE_URL
  ]);
}
const describeWithDatabase = databaseUrl && migrationDatabaseUrl ? describe : describe.skip;

describeWithDatabase("academic load PostgreSQL integration", () => {
  const pool = new Pool({ connectionString: databaseUrl });
  const migrationPool = new Pool({ connectionString: migrationDatabaseUrl });
  const runId = randomUUID().replaceAll("-", "");
  const env = {
    PG_POOL: pool,
    ALLOWED_ORIGIN: "http://localhost",
    PERIODO_MATRICULAS: "",
    PERIODO_OPERATIVO: ""
  } as BackendEnv;
  const actorId = `load-test-${runId}`;
  const periodId = `CNTXT-LOAD-TEST-${runId}`;
  const secondPeriodId = `${periodId}-NEXT`;
  const courseCode = `COURSE-LOAD-${runId}`;
  const teacherId = `TEACHER-LOAD-${runId}`;
  const studentIds = [`STUDENT-LOAD-${runId}-1`, `STUDENT-LOAD-${runId}-2`];
  const loadIds: string[] = [];

  beforeAll(async () => {
    const [migrationIdentity, runtimeIdentity] = await Promise.all([
      migrationPool.query<{ database: string }>("SELECT current_database() AS database"),
      pool.query<{ database: string }>("SELECT current_database() AS database")
    ]);
    if (migrationIdentity.rows[0]?.database !== runtimeIdentity.rows[0]?.database) {
      throw new Error("Academic load migration and runtime roles must connect to the same isolated test database.");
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
    await pool.query("DELETE FROM cntxt.academic_admin_audit WHERE actor_user_id = $1", [actorId]);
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
    const load = await prepareAcademicImport(env, records(rows), actorId, fileHash);
    loadIds.push(load.importId);
    return load;
  };

  it("applies a matching preview and still detects changes before confirmation", async () => {
    const initial = await prepare([fixture(studentIds[0] ?? "")]);
    expect(initial.status).toBe("ready");

    const initialApply = await applyAcademicImport(env, initial.importId, actorId);
    expect(initialApply.import).toMatchObject({ status: "applied", appliedAt: expect.any(String) });

    const concurrent = await prepare([fixture(studentIds[0] ?? "", { NombresDeEstudiante: "Updated source name" })]);
    expect(concurrent.status).toBe("ready");
    await pool.query("UPDATE cntxt.students SET student_first_name = 'Concurrent change' WHERE student_id = $1", [
      studentIds[0]
    ]);
    await expect(applyAcademicImport(env, concurrent.importId, actorId)).rejects.toMatchObject({
      code: "IMPORT_PREVIEW_STALE"
    });

    await refreshAcademicImportPreview(env, concurrent.importId);
    const refreshedApply = await applyAcademicImport(env, concurrent.importId, actorId);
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

    await applyAcademicImport(env, load.importId, actorId);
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
    await applyAcademicImport(env, first.importId, actorId);

    await pool.query(
      `
      INSERT INTO cntxt.academic_overrides
        (entity_type, period_id, entity_id, related_id, field_name, override_value, updated_by)
      VALUES ('student', '', $1, '', 'first_name', 'Local correction', $2)
    `,
      [studentIds[0], actorId]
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
      overrideDiscrepancies: 1
    });
    await pool.query("UPDATE cntxt.students SET student_first_name = 'Concurrent change' WHERE student_id = $1", [
      studentIds[0]
    ]);
    await expect(applyAcademicImport(env, second.importId, actorId)).rejects.toMatchObject({
      code: "IMPORT_PREVIEW_STALE"
    });
    await refreshAcademicImportPreview(env, second.importId);
    await applyAcademicImport(env, second.importId, actorId);

    const state = await pool.query<{
      student_first_name: string;
      student_code: string;
      override_value: string;
      first_active: boolean;
      second_active: boolean;
    }>(
      `
      SELECT s.student_first_name, s.student_code, o.override_value,
        first_enrollment.active AS first_active, second_enrollment.active AS second_active
      FROM cntxt.students s
      JOIN cntxt.academic_overrides o ON o.entity_type = 'student' AND o.entity_id = s.student_id
        AND o.field_name = 'first_name'
      JOIN cntxt.enrollments first_enrollment ON first_enrollment.student_id = s.student_id
        AND first_enrollment.period_id = $2
      JOIN cntxt.enrollments second_enrollment ON second_enrollment.student_id = $3
        AND second_enrollment.period_id = $2
      WHERE s.student_id = $1
    `,
      [studentIds[0], periodId, studentIds[1]]
    );
    expect(state.rows[0]).toMatchObject({
      student_first_name: "Updated source",
      student_code: "CODE-1",
      override_value: "Local correction",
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
    const repeatedApply = await applyAcademicImport(env, repeat.importId, actorId);
    expect(Object.values(repeatedApply.written).every((count) => count === 0)).toBe(true);
    await deleteAcademicImport(env, repeat.importId, actorId);
  });
});
