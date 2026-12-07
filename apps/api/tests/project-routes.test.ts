import { afterEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { Server } from "node:http";
import type { ProyectoBorrador, ProyectoPayload } from "@cntxt/shared";
import { ProjectService } from "@cntxt/backend/projects";
import type { ProjectActor, ProjectPermissionPort, ProjectRepository } from "@cntxt/backend/projects";
import { createProjectRouter } from "../src/http/routes/projects";

const actor: ProjectActor = { id: "teacher-1", email: "teacher@example.test" };
const payload: ProyectoPayload = {
  idGrupo: "group-1",
  autorizacionDatos: false,
  titulo: "",
  enunciado: "",
  listaIras: [],
  listaEvidenciasProducto: [],
  listaEvidenciasDesempeno: [],
  ModalidadMuestra: "",
  detalleModalidadMuestra: "",
  listaLineasInvest: [],
  listaAgendaCteiEx: [],
  listaProyectos: [
    {
      numeroProyecto: 1,
      titulo: "",
      contexto: [],
      esPia: false,
      integraciones: [],
      estudiantes: [{ identificacion: "private-student-id", equipoNumero: 1 }]
    }
  ]
};

const servers: Server[] = [];

const startServer = async (hasPermission = true, authenticated = true, unexpectedFailure = false) => {
  const repository: ProjectRepository = {
    projectForGroup: vi.fn(async () => null),
    projectDraftForGroup: vi.fn(async () => null),
    projectDraftsForUser: vi.fn(async () => []),
    saveDraft: vi.fn(async (normalizedPayload): Promise<ProyectoBorrador> => ({
      estado: "Borrador",
      version: 1,
      fechaActualizacion: "2026-01-01T00:00:00.000Z",
      payload: normalizedPayload
    })),
    saveProject: vi.fn(async () => {
      if (unexpectedFailure) throw new Error("Unexpected persistence failure.");
      return { id: "project-1", updated: false, version: 1 };
    })
  };
  const permissions: ProjectPermissionPort = { hasPermission: vi.fn(async () => hasPermission) };
  const app = express();
  app.use(createProjectRouter(new ProjectService(repository, permissions), async () => (authenticated ? actor : null)));
  app.use((error: unknown, _request: express.Request, response: express.Response, next: express.NextFunction) => {
    void next;
    response.status(500).json({ forwarded: error instanceof Error ? error.message : "unknown" });
  });
  const server = app.listen(0);
  servers.push(server);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected an ephemeral TCP server.");
  return { baseUrl: `http://127.0.0.1:${address.port}`, repository };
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

describe("project HTTP routes", () => {
  it("persists privacy-normalized drafts through the application service", async () => {
    const { baseUrl, repository } = await startServer();
    const response = await fetch(`${baseUrl}/api/grupos/group-1/proyecto/borrador`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ payload })
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      payload: { listaProyectos: [{ estudiantes: [] }] }
    });
    expect(repository.saveDraft).toHaveBeenCalledWith(
      expect.objectContaining({ listaProyectos: [expect.objectContaining({ estudiantes: [] })] }),
      actor,
      undefined
    );
  });

  it("rejects unauthenticated and unauthorized requests at the application boundary", async () => {
    const unauthenticated = await startServer(true, false);
    const unauthenticatedResponse = await fetch(`${unauthenticated.baseUrl}/api/proyectos/borradores`);
    expect(unauthenticatedResponse.status).toBe(401);

    const unauthorized = await startServer(false);
    const unauthorizedResponse = await fetch(`${unauthorized.baseUrl}/api/grupos/group-1/proyecto`);
    expect(unauthorizedResponse.status).toBe(403);
  });

  it("maps group mismatch application failures to the existing HTTP conflict response", async () => {
    const { baseUrl } = await startServer();
    const response = await fetch(`${baseUrl}/api/grupos/other-group/proyecto`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "GROUP_MISMATCH" }
    });
  });

  it("preserves project validation status, code, and details from the application service", async () => {
    const { baseUrl } = await startServer();
    const response = await fetch(`${baseUrl}/api/grupos/group-1/proyecto`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({})
    });

    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "VALIDATION_ERROR", details: [] }
    });
  });

  it("returns a client error for malformed JSON instead of treating it as an internal failure", async () => {
    const { baseUrl } = await startServer();
    const response = await fetch(`${baseUrl}/api/grupos/group-1/proyecto`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: "{"
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "INVALID_JSON" }
    });
  });

  it("forwards unexpected application/infrastructure errors to Express error middleware", async () => {
    const { baseUrl } = await startServer(true, true, true);
    const response = await fetch(`${baseUrl}/api/grupos/group-1/proyecto`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ forwarded: "Unexpected persistence failure." });
  });
});
