import { describe, expect, it, vi } from "vitest";
import type { ProjectPermissionPort, ProjectRepository } from "../../src/application/ports/project-repository";
import { ProjectService } from "../../src/application/projects/project-service";
import { ApplicationError } from "../../src/application/errors";
import type { ProyectoBorrador, ProyectoPayload } from "@cntxt/shared";

const actor = { id: "auth-user-1", email: "teacher@example.test" };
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
      estudiantes: [{ identificacion: "student-1", equipoNumero: 1 }]
    }
  ]
};

const createService = (hasPermission = true) => {
  const repository: ProjectRepository = {
    projectForGroup: vi.fn(),
    projectDraftForGroup: vi.fn(),
    projectDraftsForUser: vi.fn(async () => []),
    saveDraft: vi.fn(async (normalizedPayload: ProyectoPayload): Promise<ProyectoBorrador> => ({
      estado: "Borrador",
      version: 1,
      fechaActualizacion: "2026-01-01T00:00:00.000Z",
      payload: normalizedPayload
    })),
    saveProject: vi.fn(async () => ({ id: "project-1", updated: false, version: 1 }))
  };
  const permissions: ProjectPermissionPort = {
    hasPermission: vi.fn(async () => hasPermission)
  };
  return { service: new ProjectService(repository, permissions), repository, permissions };
};

describe("ProjectService", () => {
  it("checks project permission and applies draft privacy normalization before persistence", async () => {
    const { service, repository, permissions } = createService();
    await service.saveDraft("group-1", payload, actor);
    expect(permissions.hasPermission).toHaveBeenCalledWith(actor.id, "project.register");
    expect(repository.saveDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        idGrupo: "group-1",
        listaProyectos: [expect.objectContaining({ estudiantes: [] })]
      }),
      actor,
      undefined
    );
  });

  it("rejects actors without project registration permission", async () => {
    const { service, repository } = createService(false);
    await expect(service.saveDraft("group-1", payload, actor)).rejects.toBeInstanceOf(ApplicationError);
    expect(repository.saveDraft).not.toHaveBeenCalled();
  });

  it("requires project registration permission before listing draft summaries", async () => {
    const { service, repository, permissions } = createService(false);
    await expect(service.draftsForUser(actor)).rejects.toMatchObject({
      code: "PERMISSION_REQUIRED"
    });
    expect(permissions.hasPermission).toHaveBeenCalledWith(actor.id, "project.register");
    expect(repository.projectDraftsForUser).not.toHaveBeenCalled();
  });

  it("lists draft summaries after checking project registration permission", async () => {
    const { service, repository, permissions } = createService();
    await expect(service.draftsForUser(actor)).resolves.toEqual([]);
    expect(permissions.hasPermission).toHaveBeenCalledWith(actor.id, "project.register");
    expect(repository.projectDraftsForUser).toHaveBeenCalledWith(actor);
  });

  it("rejects registration payloads whose group differs from the route", async () => {
    const { service, repository } = createService();
    await expect(service.saveProject("another-group", payload, actor)).rejects.toMatchObject({
      code: "GROUP_MISMATCH"
    });
    expect(repository.saveProject).not.toHaveBeenCalled();
  });

  it("translates project-domain validation into an application error with details", async () => {
    const { service, repository } = createService();

    await expect(service.saveProject("group-1", {}, actor)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      details: [],
      kind: "validation"
    });
    expect(repository.saveProject).not.toHaveBeenCalled();
  });

  it("passes a correctly scoped registration and actor to the repository port", async () => {
    const { service, repository } = createService();
    await expect(service.saveProject("group-1", payload, actor)).resolves.toEqual({
      id: "project-1",
      updated: false,
      version: 1
    });
    expect(repository.saveProject).toHaveBeenCalledWith(payload, actor);
  });
});
