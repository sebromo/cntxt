import { afterEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { Server } from "node:http";
import { AcademicAdminService } from "@cntxt/backend/academic-administration";
import type { AcademicAdminRepository, AcademicAdminTransaction } from "@cntxt/backend/academic-administration";
import { createAcademicAdminRouter } from "../src/http/routes/academic-admin";

const servers: Server[] = [];

const startServer = async (
  canManage = true,
  administrator = true,
  authenticated = true,
  hasActiveTeacher = true,
  teacherExists = true
) => {
  const transaction: AcademicAdminTransaction = {
    createRecord: vi.fn(async () => undefined),
    teacherExists: vi.fn(async () => teacherExists),
    sourceValue: vi.fn(async () => "Original"),
    overrideValue: vi.fn(async () => null),
    setOverride: vi.fn(async () => undefined),
    removeOverride: vi.fn(async () => "Old value"),
    recordAudit: vi.fn(async () => undefined),
    activeTeacherExists: vi.fn(async () => hasActiveTeacher),
    identityProvider: vi.fn(async () => ({ providerId: "google", providerSubject: "google-subject" })),
    isVerifiedUser: vi.fn(async () => true),
    lockTeacherIdentityClaims: vi.fn(async () => []),
    createTeacherIdentityLink: vi.fn(async () => undefined),
    deleteTeacherIdentityLink: vi.fn(async () => ({
      auth_user_id: "identity-1",
      provider_issuer: "https://accounts.google.com",
      provider_subject: "google-subject"
    }))
  };
  const repository: AcademicAdminRepository = {
    listRecords: vi.fn(async (entity, search, period, limit, offset) => ({
      total: 1,
      records: [{ entity, search, period, limit, offset }]
    })),
    auditHistory: vi.fn(async () => ({ total: 0, rows: [] })),
    identityOptions: vi.fn(async () => ({ teachers: [], identities: [] })),
    transaction: vi.fn(async (operation) => operation(transaction))
  };
  const access = {
    hasAcademicManagePermission: vi.fn(async () => canManage),
    isAdministrator: vi.fn(async () => administrator)
  };
  const app = express();
  app.use(
    createAcademicAdminRouter(
      new AcademicAdminService(repository, access),
      async () => (authenticated ? { id: "actor-1" } : null),
      "20262"
    )
  );
  const server = app.listen(0);
  servers.push(server);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected an ephemeral TCP server.");
  return { baseUrl: `http://127.0.0.1:${address.port}`, repository, transaction };
};

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve, reject) => {
          server.closeAllConnections();
          server.close((error) => (error ? reject(error) : resolve()));
        })
    )
  );
});

describe("academic administration HTTP routes", () => {
  it("preserves record-list query filters and pagination", async () => {
    const { baseUrl, repository } = await startServer();
    const response = await fetch(`${baseUrl}/api/admin/records?entity=teacher&q=ada&period=20261&limit=25&offset=50`);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      records: [{ entity: "teacher", search: "ada", period: "20261", limit: 25, offset: 50 }]
    });
    expect(repository.listRecords).toHaveBeenCalledWith("teacher", "ada", "20261", 25, 50);
  });

  it("keeps the existing record-update contract and enforces academic.manage", async () => {
    const allowed = await startServer();
    const response = await fetch(`${allowed.baseUrl}/api/admin/records`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ entity: "teacher", key: { teacher_id: "T-1" }, fields: { first_name: "New" } })
    });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ saved: true });
    expect(allowed.transaction.setOverride).toHaveBeenCalledWith(
      "actor-1",
      "teacher",
      { teacher_id: "T-1" },
      "first_name",
      "New"
    );

    const denied = await startServer(false);
    const deniedResponse = await fetch(`${denied.baseUrl}/api/admin/records?entity=teacher`);
    expect(deniedResponse.status).toBe(403);
    await expect(deniedResponse.json()).resolves.toMatchObject({
      error: { code: "PERMISSION_REQUIRED" }
    });
  });

  it("keeps teacher identity link contracts and administrator authorization", async () => {
    const { baseUrl, transaction } = await startServer();
    const response = await fetch(`${baseUrl}/api/admin/teacher-links`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ teacherId: "T-1", authUserId: "identity-1" })
    });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ linked: true });
    expect(transaction.createTeacherIdentityLink).toHaveBeenCalled();

    const denied = await startServer(true, false);
    const deniedResponse = await fetch(`${denied.baseUrl}/api/admin/teacher-links`);
    expect(deniedResponse.status).toBe(403);
    await expect(deniedResponse.json()).resolves.toMatchObject({ error: { code: "ADMIN_REQUIRED" } });

    const missingTeacher = await startServer(true, true, true, false);
    const missingTeacherResponse = await fetch(`${missingTeacher.baseUrl}/api/admin/teacher-links`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ teacherId: "T-missing", authUserId: "identity-1" })
    });
    expect(missingTeacherResponse.status).toBe(404);
    await expect(missingTeacherResponse.json()).resolves.toMatchObject({ error: { code: "TEACHER_NOT_FOUND" } });
  });

  it("maps translated academic policy failures to the existing validation response", async () => {
    const invalidAssignment = await startServer(true, true, true, true, false);
    const response = await fetch(`${invalidAssignment.baseUrl}/api/admin/records`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        entity: "group",
        key: { period_id: "P", group_id: "G" },
        fields: { teacher_id: "T-missing" }
      })
    });

    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "TEACHER_NOT_FOUND" }
    });
  });

  it("supports record creation, override removal, audit pagination, and teacher unlinking", async () => {
    const { baseUrl, repository, transaction } = await startServer();

    const created = await fetch(`${baseUrl}/api/admin/records`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ entity: "course", key: { course_code: "MATH-1" }, fields: { course_name: "Algebra" } })
    });
    expect(created.status).toBe(200);
    await expect(created.json()).resolves.toEqual({ saved: true });
    expect(transaction.createRecord).toHaveBeenCalledWith(
      "course",
      { course_code: "MATH-1" },
      { course_name: "Algebra" }
    );

    const removed = await fetch(`${baseUrl}/api/admin/overrides`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ entity: "teacher", key: { teacher_id: "T-1" }, field: "first_name" })
    });
    expect(removed.status).toBe(200);
    await expect(removed.json()).resolves.toEqual({ removed: true });

    const audit = await fetch(`${baseUrl}/api/admin/audit?limit=20&offset=2`);
    expect(audit.status).toBe(200);
    expect(repository.auditHistory).toHaveBeenCalledWith(20, 2);

    const unlinked = await fetch(`${baseUrl}/api/admin/teacher-links/T-1`, { method: "DELETE" });
    expect(unlinked.status).toBe(200);
    await expect(unlinked.json()).resolves.toEqual({ unlinked: true });
  });

  it("returns client errors for malformed JSON and unauthenticated requests", async () => {
    const malformed = await startServer();
    const malformedResponse = await fetch(`${malformed.baseUrl}/api/admin/records`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{"
    });
    expect(malformedResponse.status).toBe(400);
    await expect(malformedResponse.json()).resolves.toMatchObject({ error: { code: "INVALID_JSON" } });

    const unauthenticated = await startServer(true, true, false);
    const unauthenticatedResponse = await fetch(`${unauthenticated.baseUrl}/api/admin/audit`);
    expect(unauthenticatedResponse.status).toBe(401);

    const unauthenticatedMalformed = await startServer(true, true, false);
    const unauthenticatedMalformedResponse = await fetch(`${unauthenticatedMalformed.baseUrl}/api/admin/records`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{"
    });
    expect(unauthenticatedMalformedResponse.status).toBe(401);
  });
});
