import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BackendEnv } from "../src/env";
import type { AuthUser } from "@cntxt/shared";

const adminMocks = vi.hoisted(() => ({
  isAcademicAdmin: vi.fn(),
  listAcademicImports: vi.fn(),
  deleteAcademicImport: vi.fn(),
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

vi.mock("../src/db/migrations", () => ({ applyMigrations: vi.fn() }));
vi.mock("../src/academic-admin", () => ({
  ...adminMocks,
  isAcademicEntity: (value: string) => ["teacher", "student", "course", "group", "enrollment"].includes(value)
}));
vi.mock("../src/academic-loads/service", () => ({
  prepareAcademicImport: adminMocks.prepareAcademicImport,
  listAcademicImports: adminMocks.listAcademicImports,
  deleteAcademicImport: adminMocks.deleteAcademicImport,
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

const request = (path: string, method = "GET") =>
  new Request(`https://api.example${path}`, {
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

  it("allows admins to request grouped warnings from an import preview", async () => {
    adminMocks.isAcademicAdmin.mockResolvedValue(true);
    adminMocks.listAcademicImportRows.mockResolvedValue({ total: 1, rows: [{ code: "GROUP_SCHEDULE_VARIATION" }] });
    const response = await fetchApi(
      request("/api/admin/imports/123e4567-e89b-12d3-a456-426614174000/rows?kind=warnings"),
      env,
      user
    );
    expect(response.status).toBe(200);
    expect(adminMocks.listAcademicImportRows).toHaveBeenCalledWith(
      env,
      "123e4567-e89b-12d3-a456-426614174000",
      "warnings",
      50,
      0
    );
  });

  it("rejects import deletion for users without admin access", async () => {
    adminMocks.isAcademicAdmin.mockResolvedValue(false);
    const response = await fetchApi(
      request("/api/admin/imports/123e4567-e89b-12d3-a456-426614174000", "DELETE"),
      env,
      user
    );
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "ADMIN_REQUIRED" } });
    expect(adminMocks.deleteAcademicImport).not.toHaveBeenCalled();
  });

  it("allows admins to delete one import and its staged history", async () => {
    adminMocks.isAcademicAdmin.mockResolvedValue(true);
    adminMocks.deleteAcademicImport.mockResolvedValue(undefined);
    const response = await fetchApi(
      request("/api/admin/imports/123e4567-e89b-12d3-a456-426614174000", "DELETE"),
      env,
      user
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ deleted: true });
    expect(adminMocks.deleteAcademicImport).toHaveBeenCalledWith(
      env,
      "123e4567-e89b-12d3-a456-426614174000",
      user.subject
    );
  });

  it("reports allowlist access without exposing other admin operations", async () => {
    adminMocks.isAcademicAdmin.mockResolvedValue(true);
    const response = await fetchApi(request("/api/admin/access"), env, user);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ isAdmin: true });
  });
});
