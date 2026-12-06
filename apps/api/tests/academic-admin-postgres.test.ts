import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { AcademicAdminService } from "@cntxt/backend/application/academic-admin/academic-admin-service";
import { PostgresAcademicAdminRepository } from "@cntxt/backend/infrastructure/postgres/repositories/academic-admin-repository";
import type { BackendEnv } from "@cntxt/backend";
import { assertPostgres19 } from "@cntxt/backend/db/postgres";
import { assertDedicatedDatabaseUrl } from "../src/database-safety";

const databaseUrl = process.env.AUTH_TEST_DATABASE_URL;
if (databaseUrl) assertDedicatedDatabaseUrl(databaseUrl, "test", [process.env.DATABASE_URL]);

describe.skipIf(!databaseUrl)("academic administration PostgreSQL integration", () => {
  if (!databaseUrl) return;

  const pool = new Pool({ connectionString: databaseUrl, application_name: "cntxt-academic-admin-tests" });
  const actorId = `academic-admin-test-${crypto.randomUUID()}`;
  const teacherId = `CNTXT-TEST-ACADEMIC-ADMIN-${crypto.randomUUID()}`;
  const env: BackendEnv = {
    PG_POOL: pool,
    ALLOWED_ORIGIN: "http://localhost:5173",
    GOOGLE_ALLOWED_DOMAIN: "example.test",
    PERIODO_MATRICULAS: "20262",
    PERIODO_OPERATIVO: "20262"
  };
  const repository = new PostgresAcademicAdminRepository(env);
  const service = new AcademicAdminService(repository, {
    hasAcademicManagePermission: async () => true,
    isAdministrator: async () => true
  });

  beforeAll(async () => {
    await assertPostgres19(pool);
  });

  afterAll(async () => {
    try {
      await pool.query("DELETE FROM cntxt.academic_admin_audit WHERE actor_user_id = $1", [actorId]);
      await pool.query("DELETE FROM cntxt.academic_overrides WHERE entity_type = 'teacher' AND entity_id = $1", [
        teacherId
      ]);
      await pool.query("DELETE FROM cntxt.teacher_auth_links WHERE teacher_id = $1", [teacherId]);
      await pool.query("DELETE FROM cntxt.teachers WHERE teacher_id = $1", [teacherId]);
    } finally {
      await pool.end();
    }
  });

  it("persists records, attributable overrides, removals, and audit history", async () => {
    await service.writeRecord(
      actorId,
      "teacher",
      { teacher_id: teacherId },
      {
        first_name: "Original",
        last_name: "Synthetic",
        institutional_email: `${teacherId.toLowerCase()}@example.test`
      },
      true
    );

    const created = await service.listRecords(actorId, "teacher", teacherId, "20262", 10, 0);
    expect(created).toMatchObject({
      total: 1,
      records: [{ id: teacherId, first_name: "Original", last_name: "Synthetic" }]
    });

    await service.writeRecord(actorId, "teacher", { teacher_id: teacherId }, { first_name: "Corrected" }, false);
    const corrected = await service.listRecords(actorId, "teacher", teacherId, "20262", 10, 0);
    expect(corrected.records[0]).toMatchObject({ first_name: "Corrected" });
    await expect(
      pool.query(
        "SELECT updated_by FROM cntxt.academic_overrides WHERE entity_type = 'teacher' AND entity_id = $1 AND field_name = 'first_name'",
        [teacherId]
      )
    ).resolves.toMatchObject({ rows: [{ updated_by: actorId }] });

    await service.removeOverride(actorId, "teacher", { teacher_id: teacherId }, "first_name");
    const restored = await service.listRecords(actorId, "teacher", teacherId, "20262", 10, 0);
    expect(restored.records[0]).toMatchObject({ first_name: "Original" });

    const history = await pool.query<{ action: string; actor_user_id: string }>(
      "SELECT action, actor_user_id FROM cntxt.academic_admin_audit WHERE actor_user_id = $1 ORDER BY audit_id",
      [actorId]
    );
    expect(history.rows.map((row) => row.action)).toEqual(["record_created", "override_set", "override_removed"]);
    expect(history.rows.every((row) => row.actor_user_id === actorId)).toBe(true);
  });

  it("rolls back a duplicate record creation without adding audit history", async () => {
    const before = await pool.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM cntxt.academic_admin_audit WHERE actor_user_id = $1",
      [actorId]
    );
    await expect(
      service.writeRecord(
        actorId,
        "teacher",
        { teacher_id: teacherId },
        { first_name: "Duplicate", last_name: "Synthetic" },
        true
      )
    ).rejects.toMatchObject({ code: "ACADEMIC_RECORD_EXISTS" });

    const history = await pool.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM cntxt.academic_admin_audit WHERE actor_user_id = $1",
      [actorId]
    );
    expect(history.rows[0]?.count).toBe(before.rows[0]?.count);
  });
});
