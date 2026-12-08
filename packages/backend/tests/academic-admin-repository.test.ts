import { describe, expect, it, vi } from "vitest";
import type { Client, Pool } from "pg";
import type { BackendEnv } from "../src/env";
import { ApplicationError } from "../src/application/errors";
import { PostgresAcademicAdminRepository } from "../src/infrastructure/postgres/repositories/academic-admin-repository";

const setup = (query: (sql: string, values?: unknown[]) => Promise<{ rows: unknown[]; rowCount: number | null }>) => {
  const client = {
    query: vi.fn(query),
    release: vi.fn()
  } as unknown as Client;
  const pool = {
    connect: vi.fn(async () => client)
  } as unknown as Pool;
  const repository = new PostgresAcademicAdminRepository({ PG_POOL: pool } as BackendEnv);
  return { repository, client };
};

describe("academic administration PostgreSQL adapter", () => {
  it("preserves filtered sorting and pagination in academic record listing", async () => {
    const { repository, client } = setup(async () => ({
      rows: [{ total: 1, id: "T-1" }],
      rowCount: 1
    }));

    await expect(repository.listRecords("teacher", "a%_\\", "20262", 50, 0)).resolves.toEqual({
      total: 1,
      records: [{ total: 1, id: "T-1" }]
    });

    const [sql, values] = vi.mocked(client.query).mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toContain("LEFT JOIN cntxt.academic_overrides");
    expect(sql).toContain("ORDER BY t.teacher_id LIMIT $2 OFFSET $3");
    expect(values).toEqual(["%a\\%\\_\\\\%", 50, 0]);
  });

  it("uses the corrected institutional email when listing students", async () => {
    const { repository, client } = setup(async () => ({ rows: [], rowCount: 0 }));

    await repository.listRecords("student", "", "", 50, 0);

    const sql = vi.mocked(client.query).mock.calls[0]?.[0];
    expect(sql).toContain("coalesce(e.override_value, s.student_email_institutional) AS institutional_email");
    expect(sql).toContain("e.field_name = 'institutional_email'");
  });

  it("commits override and audit persistence atomically with the original audit text values", async () => {
    const { repository, client } = setup(async (sql) => {
      if (sql.startsWith("SELECT teacher_first_name")) {
        return { rows: [{ value: "Before" }], rowCount: 1 };
      }
      if (sql.startsWith("SELECT override_value")) return { rows: [], rowCount: 0 };
      return { rows: [], rowCount: 1 };
    });

    await repository.transaction(async (transaction) => {
      const source = await transaction.sourceValue("teacher", { teacher_id: "T-1" }, "first_name");
      const previous = await transaction.overrideValue("teacher", { teacher_id: "T-1" }, "first_name");
      await transaction.setOverride("actor-1", "teacher", { teacher_id: "T-1" }, "first_name", "After");
      await transaction.recordAudit({
        actorId: "actor-1",
        action: "override_set",
        entity: "teacher",
        key: { teacher_id: "T-1" },
        field: "first_name",
        oldValue: previous ?? source,
        newValue: "After"
      });
    });

    const calls = vi.mocked(client.query).mock.calls as unknown as Array<[string, unknown[]?]>;
    expect(calls[0]?.[0]).toBe("BEGIN");
    expect(calls.at(-1)?.[0]).toBe("COMMIT");
    const auditCall = calls.find(([sql]) => sql.includes("INSERT INTO cntxt.academic_admin_audit"));
    expect(auditCall?.[1]).toEqual([
      "actor-1",
      "override_set",
      "teacher",
      '{"teacher_id":"T-1"}',
      "first_name",
      "Before",
      "After"
    ]);
  });

  it("rolls back a failed application operation", async () => {
    const { repository, client } = setup(async () => ({ rows: [], rowCount: 0 }));
    const failure = new ApplicationError("OVERRIDE_NOT_FOUND", "Missing override.");
    await expect(repository.transaction(async () => Promise.reject(failure))).rejects.toBe(failure);
    const calls = vi.mocked(client.query).mock.calls as unknown as Array<[string]>;
    expect(calls.map(([sql]) => sql)).toEqual(["BEGIN", "ROLLBACK"]);
  });
});
