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
  let roleTargetId = "";
  let legacyLinkedUserId = "";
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
    roleTargetId = await createUser(`roles-${runId}@example.test`, "Synthetic Role Target");
    legacyLinkedUserId = await createUser(`legacy-link-${runId}@example.test`, "Synthetic Legacy Link");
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
        await pool.query("DELETE FROM cntxt.site_user_roles WHERE auth_user_id = ANY($1::text[])", [userIds]);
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

  it("stores all ordinary roles independently of academic records and updates the complete set atomically", async () => {
    const roles = ["teacher", "student", "administrative", "guest"] as const;
    await repository.updateUserRoles(operatorId, roleTargetId, [...roles]);
    await expect(repository.siteAccessForUser(roleTargetId)).resolves.toMatchObject({
      roles: ["teacher", "student", "administrative", "guest"]
    });

    await repository.updateUserRoles(operatorId, roleTargetId, ["teacher", "guest"]);
    await expect(repository.siteAccessForUser(roleTargetId)).resolves.toMatchObject({
      roles: ["teacher", "guest"]
    });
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

  it("does not derive site roles from a retained legacy identity link", async () => {
    const teacherId = `LEGACY-LINK-${runId}`;
    academicTeacherIds.push(teacherId);
    await pool.query(
      `INSERT INTO cntxt.teachers (teacher_id, teacher_email_institutional, teacher_first_name, teacher_last_name)
       VALUES ($1, 'different-source@example.test', 'Imported', 'Teacher')`,
      [teacherId]
    );
    await pool.query(
      `INSERT INTO cntxt.teacher_auth_links
        (teacher_id, auth_user_id, provider_issuer, provider_subject, linked_by)
       VALUES ($1, $2, 'legacy', 'legacy-subject', $2)`,
      [teacherId, legacyLinkedUserId]
    );

    await expect(repository.siteAccessForUser(legacyLinkedUserId)).resolves.toMatchObject({
      isAdmin: false,
      roles: [],
      permissions: []
    });
    await expect(
      pool.query("SELECT 1 FROM cntxt.teacher_auth_links WHERE auth_user_id = $1", [legacyLinkedUserId])
    ).resolves.toMatchObject({ rowCount: 1 });
  });
});
