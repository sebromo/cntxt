import express from "express";
import pino from "pino";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AcademicImportService } from "@cntxt/backend/application/academic-imports/academic-import-service";
import type { AcademicImportApplyResult, AcademicLoadView } from "@cntxt/backend/application/academic-imports/model";
import { ApplicationError } from "@cntxt/backend/application/errors";
import { createAcademicImportsRouter, type AcademicCsvReader } from "../src/http/routes/academic-imports";

const servers: Array<ReturnType<ReturnType<typeof express>["listen"]>> = [];
const actor = { id: "admin-1", email: "admin@example.test" };
const logger = pino({ level: "silent" });
const readCsv: AcademicCsvReader = async function* () {
  yield {};
};
const importView = (): AcademicLoadView => ({
  importId: "123e4567-e89b-42d3-a456-426614174000",
  period: "20262",
  status: "ready",
  uploadedAt: "2026-10-15T00:00:00.000Z",
  appliedAt: null,
  sourceRows: 1,
  errorRows: 0,
  progressRows: 1,
  progressPhase: "complete",
  summary: {},
  failureReason: null
});

const startServer = async (service: Partial<AcademicImportService>, isAuthenticated = true) => {
  const app = express();
  app.use(
    createAcademicImportsRouter(
      service as AcademicImportService,
      async (_request, response) => {
        if (!isAuthenticated) {
          response.status(401).json({ error: { code: "AUTH_REQUIRED" } });
          return null;
        }
        return actor;
      },
      logger,
      readCsv
    )
  );
  const server = app.listen(0);
  servers.push(server);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected a TCP server address.");
  return `http://127.0.0.1:${address.port}`;
};

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        })
    )
  );
  vi.clearAllMocks();
});

describe("Academic-import Express routes", () => {
  it("lists imports through the application service", async () => {
    const list = vi.fn(async () => [importView()]);
    const baseUrl = await startServer({ list });

    const response = await fetch(`${baseUrl}/api/admin/imports?limit=25&offset=10`);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual([importView()]);
    expect(list).toHaveBeenCalledWith(actor.id, 25, 10);
  });

  it("rejects applying an import unless the request explicitly confirms it", async () => {
    const apply = vi.fn(
      async (_actor: string, _importId: string, confirmed: boolean): Promise<AcademicImportApplyResult> => {
        if (!confirmed) throw new ApplicationError("IMPORT_CONFIRMATION_REQUIRED", "Confirmación requerida.");
        return {
          import: { ...importView(), status: "applied", appliedAt: "2026-10-15T00:01:00.000Z" },
          written: { courses: 0, teachers: 0, groups: 0, students: 0, enrollments: 0 }
        };
      }
    );
    const baseUrl = await startServer({ apply });

    const response = await fetch(`${baseUrl}/api/admin/imports/123e4567-e89b-42d3-a456-426614174000/apply`, {
      method: "POST"
    });

    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "IMPORT_CONFIRMATION_REQUIRED" }
    });
    expect(apply).toHaveBeenCalledWith(actor.id, "123e4567-e89b-42d3-a456-426614174000", false);
  });

  it("preserves explicit confirmation in the apply operation", async () => {
    const apply = vi.fn(async (): Promise<AcademicImportApplyResult> => ({
      import: { ...importView(), status: "applied", appliedAt: "2026-10-15T00:01:00.000Z" },
      written: { courses: 0, teachers: 0, groups: 0, students: 0, enrollments: 1 }
    }));
    const baseUrl = await startServer({ apply });

    const response = await fetch(`${baseUrl}/api/admin/imports/123e4567-e89b-42d3-a456-426614174000/apply`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirm: true })
    });

    expect(response.status).toBe(200);
    expect(apply).toHaveBeenCalledWith(actor.id, "123e4567-e89b-42d3-a456-426614174000", true);
  });
});
