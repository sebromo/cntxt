import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import type { BackendEnv } from "@cntxt/backend";
import { PostgresAccessControlRepository } from "@cntxt/backend/composition";
import { assertPostgres19 } from "@cntxt/backend/database";
import { assertDedicatedDatabaseUrl } from "../src/database-safety";
import { createAuth } from "../src/auth";

const databaseUrl = process.env.AUTH_TEST_DATABASE_URL;
if (databaseUrl) assertDedicatedDatabaseUrl(databaseUrl, "test", [process.env.DATABASE_URL]);

describe.skipIf(!databaseUrl)("administrator identity PostgreSQL transactions", () => {
  if (!databaseUrl) return;

  const pool = new Pool({ connectionString: databaseUrl, application_name: "cntxt-admin-identity-tests" });
  const runId = crypto.randomUUID();
  const operatorEmail = `operator-${runId}@example.test`;
  const targetEmail = `target-${runId}@example.test`;
  const collisionEmail = `collision-${runId}@example.test`;
  const concurrentEmail = `concurrent-${runId}@example.test`;
  const auth = createAuth(pool, {
    mode: "password",
    baseURL: "http://localhost:3000",
    secret: process.env.BETTER_AUTH_SECRET ?? "cntxt-local-fixture-secret-at-least-32-characters",
    allowedOrigins: ["http://localhost:5173"],
    allowedDomain: "example.test",
    allowPasswordSignUp: true
  });
  const env: BackendEnv = {
    DATABASE_URL: databaseUrl,
    PG_POOL: pool,
    ALLOWED_ORIGIN: "http://localhost:5173",
    GOOGLE_ALLOWED_DOMAIN: "example.test",
    PERIODO_MATRICULAS: "CNTXT-TEST-2026",
    PERIODO_OPERATIVO: "CNTXT-TEST-2026"
  };
  const repository = new PostgresAccessControlRepository(env);
  const userIds: string[] = [];
  const academicTeacherIds: string[] = [];
  const academicStudentIds: string[] = [];
  const academicCourseCodes: string[] = [];
  const academicPeriodIds: string[] = [];
  let operatorId = "";
  let targetId = "";
  let concurrentId = "";
  const failureFunction = `identity_audit_failure_${runId.replaceAll("-", "")}`;
  const failureTrigger = `${failureFunction}_trigger`;

  const createUser = async (email: string, name: string): Promise<string> => {
    const result = await auth.api.signUpEmail({
      body: { email, name, password: "cntxt-local-2026" }
    });
    const context = await auth.$context;
    await context.internalAdapter.updateUser(result.user.id, { emailVerified: true });
    userIds.push(result.user.id);
    return result.user.id;
  };

  beforeAll(async () => {
    await assertPostgres19(pool);
    operatorId = await createUser(operatorEmail, "Synthetic Operator");
    targetId = await createUser(targetEmail, "Synthetic Target");
    await createUser(collisionEmail, "Synthetic Collision");
    concurrentId = await createUser(concurrentEmail, "Synthetic Concurrent");
    await pool.query(
      "INSERT INTO cntxt.admin_users (auth_user_id, granted_by) SELECT id, $1 FROM unnest($2::text[]) AS id",
      [operatorId, [operatorId, targetId, concurrentId]]
    );
  });

  afterAll(async () => {
    try {
      await pool.query(`DROP TRIGGER IF EXISTS "${failureTrigger}" ON cntxt.academic_admin_audit`);
      await pool.query(`DROP FUNCTION IF EXISTS cntxt."${failureFunction}"()`);
      if (userIds.length > 0) {
        await pool.query("DELETE FROM cntxt.academic_overrides WHERE entity_id = ANY($1::text[])", [
          [...academicTeacherIds, ...academicStudentIds]
        ]);
        await pool.query("DELETE FROM cntxt.teacher_auth_links WHERE teacher_id = ANY($1::text[])", [
          academicTeacherIds
        ]);
        await pool.query("DELETE FROM cntxt.student_auth_links WHERE student_id = ANY($1::text[])", [
          academicStudentIds
        ]);
        await pool.query("DELETE FROM cntxt.academic_admin_audit WHERE actor_user_id = ANY($1::text[])", [userIds]);
        await pool.query("DELETE FROM cntxt.enrollments WHERE student_id = ANY($1::text[])", [academicStudentIds]);
        await pool.query("DELETE FROM cntxt.academic_groups WHERE period_id = ANY($1::text[])", [academicPeriodIds]);
        await pool.query("DELETE FROM cntxt.teachers WHERE teacher_id = ANY($1::text[])", [academicTeacherIds]);
        await pool.query("DELETE FROM cntxt.students WHERE student_id = ANY($1::text[])", [academicStudentIds]);
        await pool.query("DELETE FROM cntxt.courses WHERE course_code = ANY($1::text[])", [academicCourseCodes]);
        await pool.query("DELETE FROM cntxt.periods WHERE period_id = ANY($1::text[])", [academicPeriodIds]);
        await pool.query("DELETE FROM cntxt.admin_users WHERE auth_user_id = ANY($1::text[])", [userIds]);
        await pool.query('DELETE FROM cntxt."user" WHERE id = ANY($1::text[])', [userIds]);
      }
    } finally {
      await pool.end();
    }
  });

  it("commits an administrator identity update together with its audit entry", async () => {
    await repository.updateAdministratorIdentity(
      operatorId,
      targetId,
      { email: targetEmail, name: "Synthetic Target" },
      { email: `updated-${runId}@example.test`, name: "Updated Synthetic Target" }
    );

    const user = await pool.query<{ email: string; name: string }>(
      'SELECT email, name FROM cntxt."user" WHERE id = $1',
      [targetId]
    );
    const audit = await pool.query<{ old_value: string; new_value: string }>(
      `
        SELECT old_value, new_value FROM cntxt.academic_admin_audit
        WHERE actor_user_id = $1 AND action = 'administrator_identity_updated'
          AND entity_key->>'authUserId' = $2
      `,
      [operatorId, targetId]
    );
    expect(user.rows[0]).toEqual({ email: `updated-${runId}@example.test`, name: "Updated Synthetic Target" });
    expect(
      audit.rows.map((row) => ({ old_value: JSON.parse(row.old_value), new_value: JSON.parse(row.new_value) }))
    ).toEqual([
      {
        old_value: { email: targetEmail, name: "Synthetic Target" },
        new_value: { email: `updated-${runId}@example.test`, name: "Updated Synthetic Target" }
      }
    ]);
  });

  it("rolls back the identity update when its audit insert fails", async () => {
    await pool.query(`
      CREATE FUNCTION cntxt."${failureFunction}"() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.action = 'administrator_identity_updated' THEN
          RAISE EXCEPTION 'synthetic administrator audit failure';
        END IF;
        RETURN NEW;
      END;
      $$
    `);
    await pool.query(`
      CREATE TRIGGER "${failureTrigger}" BEFORE INSERT ON cntxt.academic_admin_audit
      FOR EACH ROW EXECUTE FUNCTION cntxt."${failureFunction}"()
    `);

    await expect(
      repository.updateAdministratorIdentity(
        operatorId,
        targetId,
        { email: `updated-${runId}@example.test`, name: "Updated Synthetic Target" },
        { email: `audit-failed-${runId}@example.test`, name: "Audit Failure Synthetic Target" }
      )
    ).rejects.toThrow("synthetic administrator audit failure");

    const user = await pool.query<{ email: string; name: string }>(
      'SELECT email, name FROM cntxt."user" WHERE id = $1',
      [targetId]
    );
    expect(user.rows[0]).toEqual({ email: `updated-${runId}@example.test`, name: "Updated Synthetic Target" });

    await pool.query(`DROP TRIGGER "${failureTrigger}" ON cntxt.academic_admin_audit`);
    await pool.query(`DROP FUNCTION cntxt."${failureFunction}"()`);
  });

  it("rolls back and reports a conflicting email without writing an audit entry", async () => {
    const before = await pool.query<{ count: string }>(
      `
        SELECT count(*)::text AS count FROM cntxt.academic_admin_audit
        WHERE actor_user_id = $1 AND action = 'administrator_identity_updated'
          AND entity_key->>'authUserId' = $2
      `,
      [operatorId, targetId]
    );

    await expect(
      repository.updateAdministratorIdentity(
        operatorId,
        targetId,
        { email: `updated-${runId}@example.test`, name: "Updated Synthetic Target" },
        { email: collisionEmail, name: "Conflicting Identity" }
      )
    ).rejects.toMatchObject({ code: "ADMIN_IDENTITY_CONFLICT" });

    const user = await pool.query<{ email: string; name: string }>(
      'SELECT email, name FROM cntxt."user" WHERE id = $1',
      [targetId]
    );
    const after = await pool.query<{ count: string }>(
      `
        SELECT count(*)::text AS count FROM cntxt.academic_admin_audit
        WHERE actor_user_id = $1 AND action = 'administrator_identity_updated'
          AND entity_key->>'authUserId' = $2
      `,
      [operatorId, targetId]
    );
    expect(user.rows[0]).toEqual({ email: `updated-${runId}@example.test`, name: "Updated Synthetic Target" });
    expect(after.rows[0]?.count).toBe(before.rows[0]?.count);
  });

  it("allows only one of two concurrent changes based on the same identity", async () => {
    const previous = { email: concurrentEmail, name: "Synthetic Concurrent" };
    const changes = await Promise.allSettled([
      repository.updateAdministratorIdentity(operatorId, concurrentId, previous, {
        email: `first-${runId}@example.test`,
        name: "First Concurrent Update"
      }),
      repository.updateAdministratorIdentity(operatorId, concurrentId, previous, {
        email: `second-${runId}@example.test`,
        name: "Second Concurrent Update"
      })
    ]);
    const user = await pool.query<{ email: string; name: string }>(
      'SELECT email, name FROM cntxt."user" WHERE id = $1',
      [concurrentId]
    );
    const audit = await pool.query<{ new_value: string }>(
      `
        SELECT new_value FROM cntxt.academic_admin_audit
        WHERE actor_user_id = $1 AND action = 'administrator_identity_updated'
          AND entity_key->>'authUserId' = $2
      `,
      [operatorId, concurrentId]
    );

    expect(changes.filter((change) => change.status === "fulfilled")).toHaveLength(1);
    expect(changes.filter((change) => change.status === "rejected")).toHaveLength(1);
    expect(user.rows[0]?.email).toMatch(/^(first|second)-[0-9a-f-]+@example\.test$/);
    expect(audit.rows).toHaveLength(1);
    expect(JSON.parse(audit.rows[0]?.new_value ?? "null")).toEqual(user.rows[0]);
  });

  it("rejects manual academic-role assignments while retaining configurable academic permissions", async () => {
    for (const role of ["teacher", "student"]) {
      await expect(
        pool.query("INSERT INTO cntxt.site_user_roles (auth_user_id, role_code, granted_by) VALUES ($1, $2, $3)", [
          targetId,
          role,
          operatorId
        ])
      ).rejects.toMatchObject({ code: "23514" });
    }

    const configured = await pool.query<{ role_code: string }>(
      "SELECT DISTINCT role_code FROM cntxt.site_role_permissions WHERE role_code IN ('teacher', 'student') ORDER BY role_code"
    );
    expect(configured.rows.map((row) => row.role_code)).toEqual(["student", "teacher"]);
  });

  it("executes the paginated people-directory query with period and status filters", async () => {
    const filters = { periodId: "2026-1", account: "absent", academic: "inactive" } as const;
    const result = await repository.userDirectory("", "all", 25, 0, filters);

    expect(result.limit).toBe(25);
    expect(result.offset).toBe(0);
    expect(result.periods).toEqual(expect.any(Array));
    expect(result.people).toEqual(expect.any(Array));
  });

  it("reconciles imported academic identities in either order and leaves ambiguous matches unlinked", async () => {
    const firstTeacherId = `AUTO-TEACHER-FIRST-${runId}`;
    const firstStudentId = `AUTO-STUDENT-FIRST-${runId}`;
    const secondTeacherId = `AUTO-TEACHER-SECOND-${runId}`;
    const secondStudentId = `AUTO-STUDENT-SECOND-${runId}`;
    const ambiguousTeacherId = `AUTO-TEACHER-AMBIGUOUS-${runId}`;
    const ambiguousTeacherId2 = `AUTO-TEACHER-AMBIGUOUS-2-${runId}`;
    const periodId = `AUTO-PERIOD-${runId}`;
    const firstCourse = `AUTO-COURSE-1-${runId}`;
    const secondCourse = `AUTO-COURSE-2-${runId}`;
    const ambiguousCourse = `AUTO-COURSE-3-${runId}`;
    const ambiguousCourse2 = `AUTO-COURSE-4-${runId}`;
    academicTeacherIds.push(firstTeacherId, secondTeacherId, ambiguousTeacherId, ambiguousTeacherId2);
    academicStudentIds.push(firstStudentId, secondStudentId);
    academicCourseCodes.push(firstCourse, secondCourse, ambiguousCourse, ambiguousCourse2);
    academicPeriodIds.push(periodId);

    const firstTeacherUserId = await createUser(`first-teacher-${runId}@example.test`, "First Teacher");
    const firstStudentUserId = await createUser(`first-student-${runId}@example.test`, "First Student");
    await repository.reconcileAcademicIdentity(firstTeacherUserId, ["another.test"]);
    await repository.reconcileAcademicIdentity(firstTeacherUserId, ["example.test"]);
    await repository.reconcileAcademicIdentity(firstStudentUserId, ["example.test"]);
    await expect(
      pool.query("SELECT 1 FROM cntxt.teacher_auth_links WHERE auth_user_id = $1", [firstTeacherUserId])
    ).resolves.toMatchObject({ rowCount: 0 });

    await pool.query("INSERT INTO cntxt.periods (period_id) VALUES ($1)", [periodId]);
    for (const [teacherId, studentId, courseCode, email, firstName, studentEmail] of [
      [
        firstTeacherId,
        firstStudentId,
        firstCourse,
        `first-teacher-${runId}@example.test`,
        "First",
        `first-student-${runId}@example.test`
      ],
      [
        secondTeacherId,
        secondStudentId,
        secondCourse,
        `second-teacher-${runId}@example.test`,
        "Second",
        `second-student-${runId}@example.test`
      ],
      [ambiguousTeacherId, "", ambiguousCourse, `ambiguous-teacher-${runId}@example.test`, "Ambiguous", ""],
      [ambiguousTeacherId2, "", ambiguousCourse2, `ambiguous-teacher-${runId}@example.test`, "Ambiguous Two", ""]
    ]) {
      await pool.query(
        `INSERT INTO cntxt.teachers
          (teacher_id, teacher_email_institutional, teacher_first_name, teacher_last_name)
         VALUES ($1, $2, $3, 'Synthetic')`,
        [teacherId, email, firstName]
      );
      await pool.query(
        "INSERT INTO cntxt.courses (course_code, internal_code, course_name) VALUES ($1, $1, 'Synthetic Course')",
        [courseCode]
      );
      await pool.query(
        `INSERT INTO cntxt.academic_groups
          (period_id, group_id, course_code, teacher_id, group_number)
         VALUES ($1, $2, $3, $4, '01')`,
        [periodId, `${courseCode}-GROUP`, courseCode, teacherId]
      );
      if (studentId) {
        await pool.query(
          `INSERT INTO cntxt.students (student_id, student_first_name, student_last_name, student_email_institutional)
           VALUES ($1, 'Synthetic', 'Student', $2)`,
          [studentId, studentEmail]
        );
        await pool.query(
          `INSERT INTO cntxt.enrollments (period_id, group_id, student_id, active)
           VALUES ($1, $2, $3, true)`,
          [periodId, `${courseCode}-GROUP`, studentId]
        );
      }
    }

    const secondTeacherUserId = await createUser(`second-teacher-${runId}@example.test`, "Second Teacher");
    const secondStudentUserId = await createUser(`second-student-${runId}@example.test`, "Second Student");
    const ambiguousUserId = await createUser(`ambiguous-teacher-${runId}@example.test`, "Ambiguous Teacher");
    await repository.reconcileAcademicIdentity(secondTeacherUserId, ["another.test"]);
    await expect(
      pool.query("SELECT 1 FROM cntxt.teacher_auth_links WHERE auth_user_id = $1", [secondTeacherUserId])
    ).resolves.toMatchObject({ rowCount: 0 });
    await repository.reconcileAcademicIdentity(firstTeacherUserId, ["example.test"]);
    await repository.reconcileAcademicIdentity(firstStudentUserId, ["example.test"]);
    await repository.reconcileAcademicIdentity(secondTeacherUserId, ["example.test"]);
    await repository.reconcileAcademicIdentity(secondStudentUserId, ["example.test"]);
    await repository.reconcileAcademicIdentity(ambiguousUserId, ["example.test"]);

    const links = await pool.query<{ auth_user_id: string; teacher_id: string }>(
      `SELECT auth_user_id, teacher_id FROM cntxt.teacher_auth_links
       WHERE teacher_id = ANY($1::text[]) ORDER BY teacher_id`,
      [[firstTeacherId, secondTeacherId, ambiguousTeacherId, ambiguousTeacherId2]]
    );
    const studentLinks = await pool.query<{ auth_user_id: string; student_id: string }>(
      `SELECT auth_user_id, student_id FROM cntxt.student_auth_links
       WHERE student_id = ANY($1::text[]) ORDER BY student_id`,
      [[firstStudentId, secondStudentId]]
    );
    expect(links.rows).toEqual([
      { auth_user_id: firstTeacherUserId, teacher_id: firstTeacherId },
      { auth_user_id: secondTeacherUserId, teacher_id: secondTeacherId }
    ]);
    expect(studentLinks.rows).toEqual([
      { auth_user_id: firstStudentUserId, student_id: firstStudentId },
      { auth_user_id: secondStudentUserId, student_id: secondStudentId }
    ]);

    const autoLinkAudit = await pool.query(
      `SELECT entity_type FROM cntxt.academic_admin_audit
       WHERE action = 'academic_identity_auto_linked' AND actor_user_id = ANY($1::text[])`,
      [[firstTeacherUserId, firstStudentUserId, secondTeacherUserId, secondStudentUserId]]
    );
    const conflictAudit = await pool.query<{ entity_key: Record<string, unknown> }>(
      `SELECT entity_key FROM cntxt.academic_admin_audit
       WHERE action = 'academic_identity_match_ambiguous' AND entity_key->>'authUserId' = $1`,
      [ambiguousUserId]
    );
    expect(autoLinkAudit.rowCount).toBe(4);
    expect(conflictAudit.rows).toHaveLength(1);
    expect(conflictAudit.rows[0]?.entity_key).toMatchObject({
      authUserId: ambiguousUserId,
      candidateIds: expect.arrayContaining([ambiguousTeacherId, ambiguousTeacherId2])
    });

    await pool.query(
      `INSERT INTO cntxt.academic_overrides
        (entity_type, entity_id, field_name, override_value, updated_by)
       VALUES ('student', $1, 'institutional_email', $2, $3)`,
      [firstStudentId, `corrected-${runId}@example.test`, operatorId]
    );
    await repository.reconcileAcademicIdentity(firstStudentUserId, ["example.test"]);
    await expect(
      pool.query("SELECT 1 FROM cntxt.student_auth_links WHERE auth_user_id = $1", [firstStudentUserId])
    ).resolves.toMatchObject({ rowCount: 0 });

    await pool.query(
      `UPDATE cntxt.academic_overrides SET override_value = $2
       WHERE entity_type = 'student' AND entity_id = $1 AND field_name = 'institutional_email'`,
      [firstStudentId, `first-student-${runId}@example.test`]
    );
    await repository.reconcileAcademicIdentity(firstStudentUserId, ["example.test"]);
    await expect(
      pool.query("SELECT 1 FROM cntxt.student_auth_links WHERE auth_user_id = $1", [firstStudentUserId])
    ).resolves.toMatchObject({ rowCount: 1 });

    await repository.reconcileAcademicIdentity(firstTeacherUserId, ["example.test"]);
    const repeatedAudit = await pool.query(
      `SELECT 1 FROM cntxt.academic_admin_audit
       WHERE action = 'academic_identity_auto_linked' AND actor_user_id = $1`,
      [firstTeacherUserId]
    );
    expect(repeatedAudit.rowCount).toBe(1);

    const authContext = await auth.$context;
    await authContext.internalAdapter.updateUser(firstTeacherUserId, {
      email: `changed-${runId}@example.test`,
      emailVerified: true
    });
    await repository.reconcileAcademicIdentity(firstTeacherUserId, ["example.test"]);
    await expect(
      pool.query("SELECT 1 FROM cntxt.teacher_auth_links WHERE auth_user_id = $1", [firstTeacherUserId])
    ).resolves.toMatchObject({ rowCount: 0 });
    await expect(repository.siteAccessForUser(firstTeacherUserId)).resolves.toMatchObject({
      roles: expect.not.arrayContaining(["teacher"])
    });

    await authContext.internalAdapter.updateUser(firstTeacherUserId, {
      email: `first-teacher-${runId}@example.test`,
      emailVerified: true
    });
    await repository.reconcileAcademicIdentity(firstTeacherUserId, ["example.test"]);
    const relinkAudit = await pool.query(
      `SELECT 1 FROM cntxt.academic_admin_audit
       WHERE action = 'academic_identity_auto_linked' AND actor_user_id = $1`,
      [firstTeacherUserId]
    );
    expect(relinkAudit.rowCount).toBe(2);
  });
});
