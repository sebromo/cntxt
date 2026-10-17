import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BackendEnv } from "../src/env";
import type { AuthUser } from "@cntxt/shared";

const adminMocks = vi.hoisted(() => ({
  isAcademicAdmin: vi.fn(),
  listAcademicImports: vi.fn(),
  adminAuditHistory: vi.fn(),
  academicIdentityOptions: vi.fn(),
  linkTeacherAuthIdentity: vi.fn(),
  unlinkTeacherAuthIdentity: vi.fn(),
  listAcademicRecords: vi.fn(),
  writeAcademicRecord: vi.fn(),
  removeAcademicOverride: vi.fn(),
  prepareAcademicImport: vi.fn(),
  getAcademicImport: vi.fn(),
  listAcademicImportRows: vi.fn(),
  refreshAcademicImportPreview: vi.fn(),
  applyAcademicImport: vi.fn()
}));

vi.mock("../src/db/migrations", () => ({ applyMigrations: vi.fn(), inspectDatabase: vi.fn() }));
vi.mock("../src/sync/sheets", () => ({ inspectSheetsSeed: vi.fn(), syncSheetsToPostgres: vi.fn() }));
vi.mock("../src/academic-admin", () => ({
  ...adminMocks,
  isAcademicEntity: (value: string) => ["teacher", "student", "course", "group", "enrollment"].includes(value)
}));
vi.mock("../src/academic-imports", () => ({
  prepareAcademicImport: adminMocks.prepareAcademicImport,
  listAcademicImports: adminMocks.listAcademicImports,
  getAcademicImport: adminMocks.getAcademicImport,
  listAcademicImportRows: adminMocks.listAcademicImportRows,
  refreshAcademicImportPreview: adminMocks.refreshAcademicImportPreview,
  applyAcademicImport: adminMocks.applyAcademicImport
}));

import { fetchApi } from "../src/index";

const env = {
  ALLOWED_ORIGIN: "https://cntxt.example",
  PERIODO_MATRICULAS: "20262"
} as BackendEnv;
const user: AuthUser = { email: "teacher@example.test", subject: "auth-user-1" };

const request = (path: string, method = "GET") => new Request(`https://api.example${path}`, {
  method,
  headers: { origin: env.ALLOWED_ORIGIN }
});

describe("academic admin route authorization", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rejects non-admin users before running admin operations", async () => {
    adminMocks.isAcademicAdmin.mockResolvedValue(false);
    const response = await fetchApi(request("/api/admin/imports"), env, user);
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "ADMIN_REQUIRED" } });
    expect(adminMocks.listAcademicImports).not.toHaveBeenCalled();
  });

  it("allows an allowlisted user to list staged imports", async () => {
    adminMocks.isAcademicAdmin.mockResolvedValue(true);
    adminMocks.listAcademicImports.mockResolvedValue([{ importId: "batch-1", status: "ready" }]);
    const response = await fetchApi(request("/api/admin/imports"), env, user);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual([{ importId: "batch-1", status: "ready" }]);
    expect(adminMocks.listAcademicImports).toHaveBeenCalledWith(env, 50, 0);
  });

  it("reports allowlist access without exposing other admin operations", async () => {
    adminMocks.isAcademicAdmin.mockResolvedValue(true);
    const response = await fetchApi(request("/api/admin/access"), env, user);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ isAdmin: true });
  });
});
