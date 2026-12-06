import { describe, expect, it, vi } from "vitest";
import { AcademicImportService } from "../../src/application/academic-imports/academic-import-service";
import { ApplicationError } from "../../src/application/errors";
import type { AcademicImportRepository } from "../../src/application/ports/academic-import-repository";
import type { SiteAuthorizationPort } from "../../src/application/ports/site-authorization";

const appliedImport = () => ({
  importId: "123e4567-e89b-42d3-a456-426614174000",
  period: "20262",
  status: "applied" as const,
  uploadedAt: "2026-10-15T00:00:00.000Z",
  appliedAt: "2026-10-15T00:01:00.000Z",
  sourceRows: 1,
  errorRows: 0,
  progressRows: 1,
  progressPhase: "complete",
  summary: {},
  failureReason: null
});

const makeService = (allowed: boolean) => {
  const repository: AcademicImportRepository = {
    prepare: vi.fn(),
    get: vi.fn(),
    list: vi.fn(async () => []),
    refreshPreview: vi.fn(),
    delete: vi.fn(),
    rows: vi.fn(),
    apply: vi.fn(async () => ({
      import: appliedImport(),
      written: { courses: 0, teachers: 0, groups: 0, students: 0, enrollments: 0 }
    }))
  };
  const authorization: SiteAuthorizationPort = {
    hasPermission: vi.fn(async () => allowed),
    isAdministrator: vi.fn(async () => false)
  };
  return {
    service: new AcademicImportService(repository, authorization),
    repository,
    authorization
  };
};

describe("AcademicImportService", () => {
  it("denies import access before listing staged records", async () => {
    const { service, repository, authorization } = makeService(false);

    await expect(service.list("user-1")).rejects.toMatchObject({
      code: "PERMISSION_REQUIRED"
    } satisfies Partial<ApplicationError>);

    expect(authorization.hasPermission).toHaveBeenCalledWith("user-1", "academic.import");
    expect(repository.list).not.toHaveBeenCalled();
  });

  it("requires explicit confirmation before applying the staged import", async () => {
    const { service, repository } = makeService(true);

    await expect(service.apply("user-1", "123e4567-e89b-42d3-a456-426614174000", false)).rejects.toMatchObject({
      code: "IMPORT_CONFIRMATION_REQUIRED"
    });
    expect(repository.apply).not.toHaveBeenCalled();
  });

  it("delegates apply only after explicit confirmation", async () => {
    const { service, repository } = makeService(true);
    const importId = "123e4567-e89b-42d3-a456-426614174000";

    await service.apply("user-1", importId, true);

    expect(repository.apply).toHaveBeenCalledWith(importId, "user-1");
  });
});
