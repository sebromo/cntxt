import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BackendEnv } from "../src/env";
import type { AuthUser } from "@cntxt/shared";

const adminMocks = vi.hoisted(() => ({
  listAcademicImports: vi.fn(),
  deleteAcademicImport: vi.fn(),
  prepareAcademicImport: vi.fn(),
  getAcademicImport: vi.fn(),
  listAcademicImportRows: vi.fn(),
  refreshAcademicImportPreview: vi.fn(),
  applyAcademicImport: vi.fn()
}));

const accessMocks = vi.hoisted(() => ({
  hasSitePermission: vi.fn(),
  isAcademicAdmin: vi.fn(),
  siteAccessForUser: vi.fn(),
  siteAccessOptions: vi.fn(),
  siteRoleSettings: vi.fn(),
  updateSiteRolePermissions: vi.fn(),
  updateSiteUserRole: vi.fn(),
  linkStudentAuthIdentity: vi.fn(),
  unlinkStudentAuthIdentity: vi.fn(),
  updateGuestProjectAccess: vi.fn()
}));

const teamMocks = vi.hoisted(() => ({
  guestProjectSummaries: vi.fn(),
  publishedTeamResults: vi.fn(),
  saveStudentTeamSubmission: vi.fn(),
  saveTeacherTeamEvaluation: vi.fn(),
  selectStudentTeam: vi.fn(),
  studentTeamOptions: vi.fn(),
  studentTeamSubmission: vi.fn(),
  teacherTeamSubmissions: vi.fn()
}));

vi.mock("../src/db/migrations", () => ({ applyMigrations: vi.fn() }));
vi.mock("../src/access-control", () => accessMocks);
vi.mock("../src/team-evaluation", () => teamMocks);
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
    accessMocks.hasSitePermission.mockResolvedValue(false);
    const response = await fetchApi(request("/api/admin/imports"), env, user);
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "PERMISSION_REQUIRED" } });
    expect(adminMocks.listAcademicImports).not.toHaveBeenCalled();
  });

  it("allows an allowlisted user to list staged imports", async () => {
    accessMocks.hasSitePermission.mockResolvedValue(true);
    adminMocks.listAcademicImports.mockResolvedValue([{ importId: "batch-1", status: "ready" }]);
    const response = await fetchApi(request("/api/admin/imports"), env, user);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual([{ importId: "batch-1", status: "ready" }]);
    expect(adminMocks.listAcademicImports).toHaveBeenCalledWith(env, 50, 0);
  });

  it("allows admins to request grouped warnings from an import preview", async () => {
    accessMocks.hasSitePermission.mockResolvedValue(true);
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
    accessMocks.hasSitePermission.mockResolvedValue(false);
    const response = await fetchApi(
      request("/api/admin/imports/123e4567-e89b-12d3-a456-426614174000", "DELETE"),
      env,
      user
    );
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "PERMISSION_REQUIRED" } });
    expect(adminMocks.deleteAcademicImport).not.toHaveBeenCalled();
  });

  it("does not implement academic record operations in the legacy Fetch router", async () => {
    accessMocks.siteAccessForUser.mockResolvedValue({
      isAdmin: true,
      roles: ["administrator"],
      permissions: ["academic.manage"]
    });
    const response = await fetchApi(request("/api/admin/records?entity=teacher"), env, user);
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "NOT_FOUND" } });
  });

  it("allows admins to delete one import and its staged history", async () => {
    accessMocks.hasSitePermission.mockResolvedValue(true);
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
    accessMocks.siteAccessForUser.mockResolvedValue({
      isAdmin: true,
      roles: ["administrator"],
      permissions: ["academic.import"]
    });
    const response = await fetchApi(request("/api/admin/access"), env, user);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      isAdmin: true,
      roles: ["administrator"],
      permissions: ["academic.import"]
    });
  });

  it("denies role management to non-administrators", async () => {
    accessMocks.siteAccessForUser.mockResolvedValue({ isAdmin: false, roles: ["administrative"], permissions: [] });
    const response = await fetchApi(request("/api/admin/roles"), env, user);
    expect(response.status).toBe(403);
    expect(accessMocks.siteRoleSettings).not.toHaveBeenCalled();
  });

  it("allows a student with team-selection permission to list available teams", async () => {
    accessMocks.siteAccessForUser.mockResolvedValue({
      isAdmin: false,
      roles: ["student"],
      permissions: ["team.choose"]
    });
    teamMocks.studentTeamOptions.mockResolvedValue([{ projectId: "project-1", teamNumber: 1 }]);
    const response = await fetchApi(request("/api/student/teams"), env, user);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual([{ projectId: "project-1", teamNumber: 1 }]);
    expect(teamMocks.studentTeamOptions).toHaveBeenCalledWith(env, user.subject);
  });

  it("denies student submission reads when the team-submission permission is absent", async () => {
    accessMocks.siteAccessForUser.mockResolvedValue({ isAdmin: false, roles: ["student"], permissions: [] });
    accessMocks.hasSitePermission.mockResolvedValue(false);
    const response = await fetchApi(request("/api/student/submissions"), env, user);
    expect(response.status).toBe(403);
    expect(teamMocks.studentTeamSubmission).not.toHaveBeenCalled();
  });
});
