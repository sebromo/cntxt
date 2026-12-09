import { beforeEach, describe, expect, it, vi } from "vitest";
import { AcademicAdminService } from "../src/application/academic-admin/academic-admin-service";
import type {
  AcademicAdminRepository,
  AcademicAdminTransaction
} from "../src/application/ports/academic-admin-repository";

const makeService = (isManager = true, isAdmin = true) => {
  const transaction: AcademicAdminTransaction = {
    createRecord: vi.fn(async () => undefined),
    teacherExists: vi.fn(async () => true),
    sourceValue: vi.fn(async () => "Original"),
    overrideValue: vi.fn(async () => null),
    setOverride: vi.fn(async () => undefined),
    removeOverride: vi.fn(async () => "Previous"),
    recordAudit: vi.fn(async () => undefined)
  };
  const repository: AcademicAdminRepository = {
    listRecords: vi.fn(async () => ({ total: 0, records: [] })),
    auditHistory: vi.fn(async () => ({ total: 0, rows: [] })),
    transaction: vi.fn(async (operation) => operation(transaction))
  };
  const access = {
    hasAcademicManagePermission: vi.fn(async () => isManager),
    isAdministrator: vi.fn(async () => isAdmin)
  };
  return { service: new AcademicAdminService(repository, access), repository, transaction, access };
};

describe("academic administration application service", () => {
  beforeEach(() => vi.clearAllMocks());

  it("requires the academic-management permission before listing records", async () => {
    const { service, repository } = makeService(false);
    await expect(service.listRecords("user-1", "teacher", "", "20262", 500, 5)).rejects.toMatchObject({
      code: "PERMISSION_REQUIRED"
    });
    expect(repository.listRecords).not.toHaveBeenCalled();
  });

  it("orchestrates a normalized override and audit in one transaction", async () => {
    const { service, repository, transaction } = makeService();
    await service.writeRecord("actor-1", "teacher", { teacher_id: "T-1" }, { first_name: " New " }, false);

    expect(repository.transaction).toHaveBeenCalledOnce();
    expect(transaction.setOverride).toHaveBeenCalledWith(
      "actor-1",
      "teacher",
      { teacher_id: "T-1" },
      "first_name",
      "New"
    );
    expect(transaction.recordAudit).toHaveBeenCalledWith({
      actorId: "actor-1",
      action: "override_set",
      entity: "teacher",
      key: { teacher_id: "T-1" },
      field: "first_name",
      oldValue: "Original",
      newValue: "New"
    });
  });

  it("applies academic email corrections without coupling them to account roles", async () => {
    const { service, transaction } = makeService();

    await service.writeRecord(
      "actor-1",
      "student",
      { student_id: "S-1" },
      { institutional_email: "student@example.test" },
      false
    );
    expect(transaction.setOverride).toHaveBeenCalledWith(
      "actor-1",
      "student",
      { student_id: "S-1" },
      "institutional_email",
      "student@example.test"
    );
  });

  it("creates records and removes overrides with attributable audit entries", async () => {
    const created = makeService();
    const fields = { course_name: " Algebra " };
    await created.service.writeRecord("actor-1", "course", { course_code: "MATH-1" }, fields, true);
    expect(created.transaction.createRecord).toHaveBeenCalledWith(
      "course",
      { course_code: "MATH-1" },
      { course_name: "Algebra" }
    );
    expect(created.transaction.recordAudit).toHaveBeenCalledWith({
      actorId: "actor-1",
      action: "record_created",
      entity: "course",
      key: { course_code: "MATH-1" },
      newValue: fields
    });

    const removed = makeService();
    await removed.service.removeOverride("actor-1", "teacher", { teacher_id: "T-1" }, "first_name");
    expect(removed.transaction.removeOverride).toHaveBeenCalledWith("teacher", { teacher_id: "T-1" }, "first_name");
    expect(removed.transaction.recordAudit).toHaveBeenCalledWith({
      actorId: "actor-1",
      action: "override_removed",
      entity: "teacher",
      key: { teacher_id: "T-1" },
      field: "first_name",
      oldValue: "Previous"
    });
  });

  it("avoids rewriting an unchanged override and rejects missing group teachers", async () => {
    const unchanged = makeService();
    vi.mocked(unchanged.transaction.overrideValue).mockResolvedValue("Same");
    await unchanged.service.writeRecord("actor-1", "teacher", { teacher_id: "T-1" }, { first_name: "Same" }, false);
    expect(unchanged.transaction.setOverride).not.toHaveBeenCalled();
    expect(unchanged.transaction.recordAudit).not.toHaveBeenCalled();

    const missingTeacher = makeService();
    vi.mocked(missingTeacher.transaction.teacherExists).mockResolvedValue(false);
    await expect(
      missingTeacher.service.writeRecord(
        "actor-1",
        "group",
        { period_id: "P", group_id: "G" },
        { teacher_id: "T-X" },
        false
      )
    ).rejects.toMatchObject({ code: "TEACHER_NOT_FOUND", kind: "validation" });
    expect(missingTeacher.transaction.setOverride).not.toHaveBeenCalled();
  });

  it("translates academic policy validation errors at the application boundary", async () => {
    const { service, repository } = makeService();

    await expect(
      service.writeRecord("actor-1", "teacher", { teacher_id: "" }, { first_name: "New" }, false)
    ).rejects.toMatchObject({
      code: "INVALID_ENTITY_KEY",
      kind: "validation"
    });
    expect(repository.transaction).not.toHaveBeenCalled();
  });
});
