import { getMigrations } from "better-auth/db/migration";
import { Pool } from "pg";
import type { BackendEnv } from "@cntxt/backend";
import { createAuth } from "./auth";
import { assertDedicatedDatabaseUrl, type DedicatedDatabasePurpose } from "./database-safety";
import { applyMigrations } from "@cntxt/backend";

export const fixturePassword = "cntxt-local-2026";
const fixtureOperationalPeriodId =
  process.env.AUTH_TEST_OPERATIONAL_PERIOD_ID ?? process.env.AUTH_TEST_PERIOD_ID ?? "CNTXT-TEST-2026";
export const fixtureTeachers = [
  {
    id: "CNTXT-TEST-TEACHER-A",
    email: "docente.alpha@example.test",
    firstName: "Docente",
    lastName: "Alfa",
    courseCode: "CNTXT101",
    courseName: "Curso sintético Alfa",
    groupId: "CNTXT101-01",
    studentId: "CNTXT-TEST-STUDENT-A",
    projectId: `${fixtureOperationalPeriodId}-CNTXT-TEST-TEACHER-A-CNTXT101-01`
  },
  {
    id: "CNTXT-TEST-TEACHER-B",
    email: "docente.beta@example.test",
    firstName: "Docente",
    lastName: "Beta",
    courseCode: "CNTXT202",
    courseName: "Curso sintético Beta",
    groupId: "CNTXT202-01",
    studentId: "CNTXT-TEST-STUDENT-B",
    projectId: `${fixtureOperationalPeriodId}-CNTXT-TEST-TEACHER-B-CNTXT202-01`
  }
] as const;

export interface SetupTestDatabaseOptions {
  databaseUrl: string;
  purpose: DedicatedDatabasePurpose;
  periodId: string;
  operationalPeriodId: string;
  allowedDomain: string;
  authSecret: string;
  baseURL: string;
  allowedOrigins: string[];
  studentEmail?: string;
  otherDatabaseUrls?: Array<string | undefined>;
}

export const setupTestDatabase = async (options: SetupTestDatabaseOptions): Promise<void> => {
  assertDedicatedDatabaseUrl(options.databaseUrl, options.purpose, options.otherDatabaseUrls);
  const pool = new Pool({ connectionString: options.databaseUrl, application_name: "cntxt-fixture-setup" });
  try {
    const env: BackendEnv = {
      DATABASE_URL: options.databaseUrl,
      PG_POOL: pool,
      ALLOWED_ORIGIN: options.allowedOrigins.join(","),
      GOOGLE_ALLOWED_DOMAIN: options.allowedDomain,
      PERIODO_MATRICULAS: options.periodId,
      PERIODO_OPERATIVO: options.operationalPeriodId
    };
    await applyMigrations(env);

    const auth = createAuth(pool, {
      mode: "password",
      baseURL: options.baseURL,
      secret: options.authSecret,
      allowedOrigins: options.allowedOrigins,
      allowedDomain: options.allowedDomain,
      allowPasswordSignUp: true
    });
    const authMigrations = await getMigrations(auth.options);
    await authMigrations.runMigrations();
    await seedAcademicFixtures(pool, options.periodId, options.operationalPeriodId);
    await seedFixtureAccounts(pool, auth, options);
  } finally {
    await pool.end();
  }
};

const seedAcademicFixtures = async (pool: Pool, periodId: string, operationalPeriodId: string): Promise<void> => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "INSERT INTO cntxt.periods (period_id) VALUES ($1) ON CONFLICT (period_id) DO UPDATE SET active = true",
      [periodId]
    );
    for (const teacher of fixtureTeachers) {
      await client.query(
        `
        INSERT INTO cntxt.teachers
          (teacher_id, teacher_email_institutional, teacher_first_name, teacher_last_name, active)
        VALUES ($1, $2, $3, $4, true)
        ON CONFLICT (teacher_id) DO UPDATE SET
          teacher_email_institutional = EXCLUDED.teacher_email_institutional,
          teacher_first_name = EXCLUDED.teacher_first_name,
          teacher_last_name = EXCLUDED.teacher_last_name,
          active = true
      `,
        [teacher.id, teacher.email, teacher.firstName, teacher.lastName]
      );
      await client.query(
        `
        INSERT INTO cntxt.courses (course_code, internal_code, course_name, course_alias, active)
        VALUES ($1, $1, $2, $2, true)
        ON CONFLICT (course_code) DO UPDATE SET course_name = EXCLUDED.course_name, active = true
      `,
        [teacher.courseCode, teacher.courseName]
      );
      await client.query(
        `
        INSERT INTO cntxt.academic_groups
          (period_id, group_id, course_code, teacher_id, group_number, active,
           teacher_email_institutional_snapshot, teacher_first_name_snapshot, teacher_last_name_snapshot)
        VALUES ($1, $2, $3, $4, '01', true, $5, $6, $7)
        ON CONFLICT (period_id, group_id) DO UPDATE SET
          course_code = EXCLUDED.course_code,
          teacher_id = EXCLUDED.teacher_id,
          group_number = EXCLUDED.group_number,
          active = true,
          teacher_email_institutional_snapshot = EXCLUDED.teacher_email_institutional_snapshot,
          teacher_first_name_snapshot = EXCLUDED.teacher_first_name_snapshot,
          teacher_last_name_snapshot = EXCLUDED.teacher_last_name_snapshot
      `,
        [periodId, teacher.groupId, teacher.courseCode, teacher.id, teacher.email, teacher.firstName, teacher.lastName]
      );
      await client.query(
        `
        INSERT INTO cntxt.students (student_id, student_first_name, student_last_name)
        VALUES ($1, 'Estudiante', $2)
        ON CONFLICT (student_id) DO UPDATE SET student_first_name = EXCLUDED.student_first_name,
          student_last_name = EXCLUDED.student_last_name
      `,
        [teacher.studentId, teacher.lastName]
      );
      await client.query(
        `
        INSERT INTO cntxt.enrollments (period_id, group_id, student_id, active)
        VALUES ($1, $2, $3, true)
        ON CONFLICT (period_id, group_id, student_id) DO UPDATE SET active = true
      `,
        [periodId, teacher.groupId, teacher.studentId]
      );
      await client.query(
        `
        INSERT INTO cntxt.curricula (course_code, curriculum_name, learning_outcome, active)
        VALUES ($1, $2, 'Resultado sintético de aprendizaje', true)
        ON CONFLICT (course_code) DO UPDATE SET curriculum_name = EXCLUDED.curriculum_name, active = true
      `,
        [teacher.courseCode, teacher.courseName]
      );
      await client.query(
        `
        INSERT INTO cntxt.curriculum_uras (course_code, ura_id, description, ordinal, active)
        VALUES ($1, 'URA-TEST', 'Unidad sintética', 0, true)
        ON CONFLICT (course_code, ura_id) DO UPDATE SET active = true
      `,
        [teacher.courseCode]
      );
      await client.query(
        `
        INSERT INTO cntxt.curriculum_eras (course_code, ura_id, era_id, description, ordinal, active)
        VALUES ($1, 'URA-TEST', 'ERA-TEST', 'Elemento sintético', 0, true)
        ON CONFLICT (course_code, ura_id, era_id) DO UPDATE SET active = true
      `,
        [teacher.courseCode]
      );
      await client.query(
        `
        INSERT INTO cntxt.curriculum_iras (course_code, ura_id, era_id, ira_id, ira_indicator, ordinal, active)
        VALUES ($1, 'URA-TEST', 'ERA-TEST', 'IRA-TEST', 'Indicador sintético', 0, true)
        ON CONFLICT (course_code, ura_id, era_id, ira_id) DO UPDATE SET active = true
      `,
        [teacher.courseCode]
      );
    }
    await client.query(
      `
      INSERT INTO cntxt.catalog_items (category, item_id, catalog_item_name, active)
      VALUES
        ('product_evidence', 'CNTXT-TEST-PRODUCT', 'Evidencia sintética de producto', true),
        ('performance_evidence', 'CNTXT-TEST-PERFORMANCE', 'Evidencia sintética de desempeño', true),
        ('sample_modality', 'CNTXT-TEST-MODALITY', 'Modalidad sintética', true),
        ('research_line', 'CNTXT-TEST-LINE', 'Línea sintética', true),
        ('agenda', 'CNTXT-TEST-AGENDA', 'Agenda sintética', true),
        ('project_context', 'CNTXT-TEST-CONTEXT', 'Contexto sintético', true)
      ON CONFLICT (category, item_id) DO UPDATE SET active = true
    `
    );
    for (const teacher of fixtureTeachers) {
      await client.query(
        `
        INSERT INTO cntxt.classroom_projects (
          project_id, period_id, enrollment_period_id, group_id, course_code, teacher_id, group_number,
          teacher_first_name_snapshot, teacher_last_name_snapshot, teacher_email_institutional_snapshot,
          course_name_snapshot, data_authorized, data_authorized_at, project_title, project_statement,
          sample_modality_id, sample_modality_detail
        ) VALUES ($1, $2, $3, $4, $5, $6, '01', $7, $8, $9, $10, true, now(), $11, $12, $13, 'Sintético')
        ON CONFLICT (period_id, group_id) DO UPDATE SET project_id = EXCLUDED.project_id,
          course_code = EXCLUDED.course_code, teacher_id = EXCLUDED.teacher_id,
          project_title = EXCLUDED.project_title, project_statement = EXCLUDED.project_statement
      `,
        [
          teacher.projectId,
          operationalPeriodId,
          periodId,
          teacher.groupId,
          teacher.courseCode,
          teacher.id,
          teacher.firstName,
          teacher.lastName,
          teacher.email,
          teacher.courseName,
          `Proyecto ${teacher.lastName}`,
          "Proyecto de prueba sin datos reales",
          "CNTXT-TEST-MODALITY"
        ]
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
};

const seedFixtureAccounts = async (
  pool: Pool,
  auth: ReturnType<typeof createAuth>,
  options: SetupTestDatabaseOptions
): Promise<void> => {
  const context = await auth.$context;
  for (const teacher of fixtureTeachers) {
    const existing = await pool.query<{ id: string }>('SELECT id FROM cntxt."user" WHERE email = $1', [teacher.email]);
    const userId =
      existing.rows[0]?.id ??
      (
        await auth.api.signUpEmail({
          body: { name: `${teacher.firstName} ${teacher.lastName}`, email: teacher.email, password: fixturePassword }
        })
      ).user.id;
    await context.internalAdapter.updateUser(userId, { emailVerified: true });
    const account = await pool.query<{ provider_id: string; provider_subject: string }>(
      `
      SELECT "providerId" AS provider_id, "accountId" AS provider_subject
      FROM cntxt.account WHERE "userId" = $1 AND "providerId" = 'credential'
      LIMIT 1
    `,
      [userId]
    );
    const identity = account.rows[0];
    if (!identity) throw new Error(`Synthetic identity missing for ${teacher.id}.`);
    await pool.query(
      `
      INSERT INTO cntxt.teacher_auth_links
        (teacher_id, auth_user_id, provider_issuer, provider_subject, linked_by)
      VALUES ($1, $2, 'urn:cntxt:better-auth', $3, 'synthetic-fixture-setup')
      ON CONFLICT (teacher_id) DO UPDATE SET
        auth_user_id = EXCLUDED.auth_user_id,
        provider_issuer = EXCLUDED.provider_issuer,
        provider_subject = EXCLUDED.provider_subject,
        linked_by = EXCLUDED.linked_by,
        linked_at = now()
    `,
      [teacher.id, userId, identity.provider_subject]
    );
  }
  if (options.studentEmail) {
    const studentEmail = options.studentEmail.trim().toLowerCase();
    const existingStudent = await pool.query<{ id: string }>('SELECT id FROM cntxt."user" WHERE email = $1', [
      studentEmail
    ]);
    const studentUserId =
      existingStudent.rows[0]?.id ??
      (
        await auth.api.signUpEmail({
          body: { name: "Estudiante Alfa", email: studentEmail, password: fixturePassword }
        })
      ).user.id;
    await context.internalAdapter.updateUser(studentUserId, { emailVerified: true });
    await pool.query(
      `
      INSERT INTO cntxt.student_auth_links (auth_user_id, student_id, linked_by)
      VALUES ($1, $2, 'synthetic-fixture-setup')
      ON CONFLICT (student_id) DO UPDATE SET auth_user_id = EXCLUDED.auth_user_id,
        linked_by = EXCLUDED.linked_by, linked_at = now()
    `,
      [studentUserId, fixtureTeachers[0].studentId]
    );
  }
  const studentFixtureSummary = options.studentEmail ? " and 1 student" : "";
  console.info(
    `Synthetic ${options.purpose} fixtures are ready for ${fixtureTeachers.length} teachers${studentFixtureSummary}.`
  );
};
