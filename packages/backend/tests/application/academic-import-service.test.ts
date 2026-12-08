import { describe, expect, it, vi } from "vitest";
import { type AcademicLoadGroupConflict, type InstitutionalCsvRecord } from "../../src/domain/academic-imports/plan";
import type { AcademicLoadComparison, AcademicLoadSummary } from "../../src/domain/academic-imports/summary";
import { AcademicImportService } from "../../src/application/academic-imports/academic-import-service";
import { ApplicationError } from "../../src/application/errors";
import type { AcademicImportRepository } from "../../src/application/ports/academic-import-repository";
import type { ActiveImportLeasePort } from "../../src/application/ports/active-import-lease";
import type { SiteAuthorizationPort } from "../../src/application/ports/site-authorization";
import type { AcademicLoadView } from "../../src/application/academic-imports/model";

const importId = "123e4567-e89b-42d3-a456-426614174000";
const hash = "a".repeat(64);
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

const stream = async function* (rows: Iterable<InstitutionalCsvRecord>): AsyncGenerator<InstitutionalCsvRecord> {
  yield* rows;
};

const summary = (): AcademicLoadSummary => ({
  period: "20262",
  periods: ["20262"],
  sourceRows: 1,
  acceptedRows: 1,
  rejectedRows: 0,
  duplicateRows: 0,
  warningCount: 0,
  studentsSeen: 1,
  studentsCreated: 0,
  studentsUpdated: 0,
  studentsUnchanged: 1,
  studentsRejected: 0,
  teachersSeen: 1,
  teachersCreated: 0,
  teachersUpdated: 0,
  teachersUnchanged: 1,
  teachersRejected: 0,
  coursesSeen: 1,
  coursesCreated: 0,
  coursesUpdated: 0,
  coursesUnchanged: 1,
  coursesRejected: 0,
  groupsSeen: 1,
  groupsCreated: 0,
  groupsUpdated: 0,
  groupsUnchanged: 1,
  groupsRejected: 0,
  enrollmentsSeen: 1,
  newEnrollments: 0,
  changedEnrollments: 0,
  unchangedEnrollments: 1,
  enrollmentsRejected: 0,
  cancelledEnrollments: 0,
  overrideDiscrepancies: 0,
  unreportedActiveEnrollments: 0
});

const comparison: AcademicLoadComparison = {
  students: { seen: 1, created: 0, updated: 0 },
  teachers: { seen: 1, created: 0, updated: 0 },
  courses: { seen: 1, created: 0, updated: 0 },
  groups: { seen: 1, created: 0, updated: 0 },
  enrollments: { seen: 1, created: 0, updated: 0, cancelled: 0 },
  overrideDiscrepancies: 0,
  unreportedActiveEnrollments: 0
};

const readyImport = (changes: Partial<AcademicLoadView> = {}): AcademicLoadView => ({
  importId,
  period: "20262",
  status: "ready",
  uploadedAt: "2026-10-15T00:00:00.000Z",
  appliedAt: null,
  sourceRows: 1,
  errorRows: 0,
  progressRows: 1,
  progressPhase: "complete",
  summary: summary(),
  failureReason: null,
  ...changes
});

const makeService = (allowed = true, overrides: Partial<AcademicImportRepository> = {}) => {
  const repository: AcademicImportRepository = {
    recoverInterrupted: vi.fn(async () => 0),
    create: vi.fn(async () => importId),
    updateProgress: vi.fn(async () => undefined),
    stagePlan: vi.fn(async () => undefined),
    discoverConflicts: vi.fn(async () => []),
    completePreparation: vi.fn(async (_id, _plan, _conflicts, summarize): Promise<AcademicLoadView> =>
      readyImport({ summary: summarize(comparison) })
    ),
    markFailed: vi.fn(async (_id, reason, processedRows) =>
      readyImport({
        status: "failed",
        failureReason: reason,
        sourceRows: processedRows,
        errorRows: processedRows,
        progressRows: processedRows,
        progressPhase: "failed"
      })
    ),
    get: vi.fn(async () => readyImport()),
    list: vi.fn(async () => []),
    refreshPreview: vi.fn(async (_id, summarize) => readyImport({ summary: summarize(summary(), comparison) })),
    delete: vi.fn(async () => undefined),
    rows: vi.fn(async () => ({ total: 0, rows: [] })),
    applicationState: vi.fn(async () => ({ status: "ready" as const, acceptedRows: 1, expired: false })),
    apply: vi.fn(async () => ({
      import: readyImport({ status: "applied", appliedAt: "2026-10-15T00:01:00.000Z" }),
      written: { courses: 0, teachers: 0, groups: 0, students: 0, enrollments: 1 }
    }))
  };
  Object.assign(repository, overrides);
  const authorization: SiteAuthorizationPort = {
    hasPermission: vi.fn(async () => allowed),
    isAdministrator: vi.fn(async () => false)
  };
  const activeImportLease: ActiveImportLeasePort = {
    withActiveImportLease: vi.fn(async (operation) => operation()),
    withExclusiveImportLease: vi.fn(async (operation) => operation())
  };
  return {
    service: new AcademicImportService(repository, authorization, activeImportLease, () => ["example.test"]),
    repository,
    authorization,
    activeImportLease
  };
};

describe("AcademicImportService", () => {
  it("denies import creation before persistence when unauthorized", async () => {
    const { service, repository, authorization } = makeService(false);

    await expect(service.prepare("user-1", stream([record()]), hash)).rejects.toMatchObject({
      code: "PERMISSION_REQUIRED"
    } satisfies Partial<ApplicationError>);

    expect(authorization.hasPermission).toHaveBeenCalledWith("user-1", "academic.import");
    expect(repository.create).not.toHaveBeenCalled();
  });

  it("rejects an invalid file hash before creating an import record", async () => {
    const { service, repository } = makeService();

    await expect(service.prepare("user-1", stream([record()]), "not-a-hash")).rejects.toMatchObject({
      code: "INVALID_FILE_HASH"
    });
    expect(repository.create).not.toHaveBeenCalled();
  });

  it("releases the active processing lease when normalization fails", async () => {
    const { service, repository, activeImportLease } = makeService();
    const brokenRecords = async function* (): AsyncGenerator<InstitutionalCsvRecord> {
      yield* [];
      throw new Error("Normalization input failed.");
    };

    await expect(service.prepare("user-1", brokenRecords(), hash)).resolves.toMatchObject({ status: "failed" });

    expect(activeImportLease.withActiveImportLease).toHaveBeenCalledOnce();
    expect(repository.markFailed).toHaveBeenCalledWith(importId, "Error interno al procesar la carga.", 0);
  });

  it("recovers interrupted parsing rows only inside an exclusive processing lease", async () => {
    const { service, repository, activeImportLease } = makeService();
    vi.mocked(repository.recoverInterrupted).mockResolvedValue(3);

    await expect(service.recoverInterrupted()).resolves.toBe(3);

    expect(activeImportLease.withExclusiveImportLease).toHaveBeenCalledOnce();
    expect(repository.recoverInterrupted).toHaveBeenCalledOnce();
  });

  it("orchestrates streaming preparation, persistence, conflicts, summary, and progress", async () => {
    const { service, repository } = makeService();
    const phases: string[] = [];
    const result = await service.prepare("user-1", stream([record()]), hash, undefined, {
      onCreated: (id) => phases.push(`created:${id}`),
      onProgress: (phase) => phases.push(phase)
    });

    expect(result.status).toBe("ready");
    expect(repository.create).toHaveBeenCalledWith(hash, "user-1");
    expect(repository.stagePlan).toHaveBeenCalledTimes(1);
    expect(repository.discoverConflicts).toHaveBeenCalledWith(importId);
    expect(repository.completePreparation).toHaveBeenCalledTimes(1);
    expect(phases).toEqual(["created:" + importId, "staging", "persisting", "preview", "complete"]);
    expect(vi.mocked(repository.create).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(repository.stagePlan).mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY
    );
    expect(vi.mocked(repository.stagePlan).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(repository.discoverConflicts).mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY
    );
  });

  it("enforces the row limit and records the failed import state", async () => {
    const { service, repository } = makeService();
    async function* overLimit(): AsyncGenerator<InstitutionalCsvRecord> {
      for (let index = 0; index <= 250_000; index += 1) yield record();
    }

    const result = await service.prepare("user-1", overLimit(), hash);

    expect(result.status).toBe("failed");
    expect(result.failureReason).toContain("límite de 250000");
    expect(repository.markFailed).toHaveBeenCalledWith(importId, expect.stringContaining("250000"), 250_001);
    expect(repository.stagePlan).not.toHaveBeenCalled();
  }, 30_000);

  it("applies database-discovered group conflicts through the domain plan before finalization", async () => {
    const conflict: AcademicLoadGroupConflict = {
      periodId: "20262",
      groupId: "COURSE-001-01",
      sourceRows: 1,
      firstRowNumber: 2
    };
    const { service, repository } = makeService(true, {
      discoverConflicts: vi.fn(async () => [conflict])
    });
    await service.prepare("user-1", stream([record()]), hash);

    const [, adjustedPlan, conflicts, summarize] = vi.mocked(repository.completePreparation).mock.calls[0] ?? [];
    expect(conflicts).toEqual([conflict]);
    expect(adjustedPlan?.groups).toHaveLength(0);
    expect(adjustedPlan?.enrollments).toHaveLength(0);
    expect(adjustedPlan?.acceptedRows).toBe(0);
    expect(adjustedPlan?.issues.at(-1)).toMatchObject({ code: "GROUP_REFERENCED_BY_PROJECT", severity: "error" });
    expect(summarize?.(comparison)).toMatchObject({ rejectedRows: 1, groupsRejected: 1, enrollmentsRejected: 1 });
  });

  it("keeps a plan with no accepted rows invalid and prevents its application", async () => {
    const { service, repository } = makeService(true, {
      completePreparation: vi.fn(async (_id, _plan, _conflicts, summarize) =>
        readyImport({ status: "invalid", summary: summarize(comparison), sourceRows: 1, errorRows: 1 })
      ),
      applicationState: vi.fn(async () => ({ status: "invalid" as const, acceptedRows: 0, expired: false }))
    });
    const result = await service.prepare("user-1", stream([record({ Periodo: "" })]), hash);

    expect(result.status).toBe("invalid");
    await expect(service.apply("user-1", importId, true)).rejects.toMatchObject({ code: "IMPORT_NOT_READY" });
    expect(repository.apply).not.toHaveBeenCalled();
  });

  it("persists failed state after a staging error instead of returning a successful preview", async () => {
    const { service, repository } = makeService(true, {
      stagePlan: vi.fn(async () => {
        throw new Error("storage failed");
      })
    });

    const result = await service.prepare("user-1", stream([record()]), hash);

    expect(result.status).toBe("failed");
    expect(result.failureReason).toBe("Error interno al procesar la carga.");
    expect(repository.markFailed).toHaveBeenCalledWith(importId, "Error interno al procesar la carga.", 1);
  });

  it("authorizes individual retrieval", async () => {
    const { service, repository } = makeService(false);
    await expect(service.get("user-1", importId)).rejects.toMatchObject({ code: "PERMISSION_REQUIRED" });
    expect(repository.get).not.toHaveBeenCalled();
  });

  it.each([
    [0, 0],
    [251, 0],
    [50, -1],
    [50, 1.5]
  ])("rejects invalid import-list pagination (%s, %s)", async (limit, offset) => {
    const { service, repository } = makeService();
    await expect(service.list("user-1", limit, offset)).rejects.toMatchObject({ code: "INVALID_PAGE" });
    expect(repository.list).not.toHaveBeenCalled();
  });

  it("retrieves a validated import list", async () => {
    const { service, repository } = makeService();
    await service.list("user-1", 25, 10);
    expect(repository.list).toHaveBeenCalledWith(25, 10);
  });

  it("refreshes only eligible previews and delegates typed summary recalculation", async () => {
    const { service, repository } = makeService();
    await service.refreshPreview("user-1", importId);
    expect(repository.refreshPreview).toHaveBeenCalledWith(importId, expect.any(Function));

    Object.assign(repository, { get: vi.fn(async () => readyImport({ status: "invalid" })) });
    await expect(service.refreshPreview("user-1", importId)).rejects.toMatchObject({ code: "IMPORT_NOT_READY" });
  });

  it("retrieves errors, warnings, and discrepancies through a validated paginated port", async () => {
    const { service, repository } = makeService();
    for (const kind of ["errors", "warnings", "discrepancies"] as const) {
      await service.rows("user-1", importId, kind, 25, 5);
    }
    expect(repository.rows).toHaveBeenNthCalledWith(1, importId, "errors", 25, 5);
    expect(repository.rows).toHaveBeenNthCalledWith(2, importId, "warnings", 25, 5);
    expect(repository.rows).toHaveBeenNthCalledWith(3, importId, "discrepancies", 25, 5);
    await expect(service.rows("user-1", importId, "errors", 0, 0)).rejects.toMatchObject({ code: "INVALID_PAGE" });
    await expect(Reflect.apply(service.rows, service, ["user-1", importId, "invalid", 50, 0])).rejects.toMatchObject({
      code: "INVALID_IMPORT_ROW_KIND"
    });
  });

  it("denies import deletion before retrieving the record", async () => {
    const { service, repository } = makeService(false);
    await expect(service.delete("user-1", importId)).rejects.toMatchObject({ code: "PERMISSION_REQUIRED" });
    expect(repository.get).not.toHaveBeenCalled();
    expect(repository.delete).not.toHaveBeenCalled();
  });

  it("rejects deletion of an import that is still processing", async () => {
    const { service, repository } = makeService(true, {
      get: vi.fn(async () => readyImport({ status: "parsing", uploadedAt: new Date().toISOString() }))
    });
    await expect(service.delete("user-1", importId)).rejects.toMatchObject({ code: "IMPORT_IN_PROGRESS" });
    expect(repository.delete).not.toHaveBeenCalled();
  });

  it("deletes an eligible import while preserving audit attribution", async () => {
    const { service, repository } = makeService();
    await service.delete("user-1", importId);
    expect(repository.delete).toHaveBeenCalledWith(importId, "user-1");
  });

  it("requires explicit application confirmation", async () => {
    const { service, repository } = makeService();
    await expect(service.apply("user-1", importId, false)).rejects.toMatchObject({
      code: "IMPORT_CONFIRMATION_REQUIRED"
    });
    expect(repository.applicationState).not.toHaveBeenCalled();
    expect(repository.apply).not.toHaveBeenCalled();
  });

  it("rejects expired previews before requesting application", async () => {
    const { service, repository } = makeService(true, {
      applicationState: vi.fn(async () => ({ status: "ready" as const, acceptedRows: 1, expired: true }))
    });
    await expect(service.apply("user-1", importId, true)).rejects.toMatchObject({ code: "IMPORT_PREVIEW_EXPIRED" });
    expect(repository.apply).not.toHaveBeenCalled();
  });

  it("rejects a ready import that contains no accepted rows", async () => {
    const { service, repository } = makeService(true, {
      applicationState: vi.fn(async () => ({ status: "ready" as const, acceptedRows: 0, expired: false }))
    });
    await expect(service.apply("user-1", importId, true)).rejects.toMatchObject({
      code: "IMPORT_NO_ACCEPTED_ROWS"
    });
    expect(repository.apply).not.toHaveBeenCalled();
  });

  it("preserves stale-preview errors from the transactional application adapter", async () => {
    const stale = new ApplicationError("IMPORT_PREVIEW_STALE", "Preview is stale.");
    const { service, repository } = makeService(true, {
      apply: vi.fn(async () => {
        throw stale;
      })
    });

    await expect(service.apply("user-1", importId, true)).rejects.toBe(stale);
    expect(repository.apply).toHaveBeenCalledWith(importId, "user-1", expect.any(Function), ["example.test"]);
  });

  it("returns the application result after a confirmed import", async () => {
    const { service, repository } = makeService();
    const result = await service.apply("user-1", importId, true);

    expect(result.import.status).toBe("applied");
    expect(result.written.enrollments).toBe(1);
    expect(repository.apply).toHaveBeenCalledWith(importId, "user-1", expect.any(Function), ["example.test"]);
  });

  it("preserves application errors from retrieval infrastructure", async () => {
    const missing = new ApplicationError("IMPORT_NOT_FOUND", "Missing.");
    const { service } = makeService(true, {
      get: vi.fn(async () => {
        throw missing;
      })
    });

    await expect(service.get("user-1", importId)).rejects.toBe(missing);
  });
});
