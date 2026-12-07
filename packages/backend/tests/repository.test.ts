import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Client } from "pg";
import type { BackendEnv } from "../src/env";
import type { ProyectoPayload } from "@cntxt/shared";

const { withClient } = vi.hoisted(() => ({ withClient: vi.fn() }));

vi.mock("../src/db/postgres", () => ({ withClient }));

import { PostgresAcademicGroupRepository } from "../src/infrastructure/postgres/repositories/academic-group-repository";
import { PostgresProjectRepository } from "../src/infrastructure/postgres/repositories/project-repository";

const env = {
  PERIODO_MATRICULAS: "20262",
  PERIODO_OPERATIVO: "20262"
} as BackendEnv;

const groupRow = {
  id_grupo: "ME0017-001",
  codigo_curso: "ME0017",
  nombre_curso: "Diseño mecánico",
  numero_grupo: "001",
  id_docente: "DOCENTE-1",
  teacher_id_source: "DOCENTE-1",
  nombre_docente: "Ana",
  apellido_docente: "Pérez",
  email_docente_institucional: "ana@example.test"
};
const user = { email: "ana@example.test", subject: "google-sub-1" };
const projectActor = { id: user.subject, email: user.email };

describe("PostgreSQL repositories", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("resolves groups through the authenticated user's explicit teacher link", async () => {
    const query = vi.fn(async (sql: string) =>
      sql.includes("teacher_auth_links") ? { rows: [{ teacher_id: "DOCENTE-1" }] } : { rows: [groupRow] }
    );
    withClient.mockImplementation(async (_env, operation) => operation({ query } as unknown as Client));

    const groups = await new PostgresAcademicGroupRepository(env).groupsForUser(user, "20262");

    expect(query).toHaveBeenCalledWith(expect.stringContaining("teacher_auth_links"), [user.subject, "20262"]);
    expect(groups[0]).toMatchObject({
      idGrupo: "ME0017-001",
      emailDocenteInstitucional: "ana@example.test"
    });
    expect(groups[0]).not.toHaveProperty("emailDocente");
  });

  it("rejects group access without a stable identity link even when email matches", async () => {
    const query = vi.fn(async (sql: string) =>
      sql.includes("teacher_auth_links") ? { rows: [] } : { rows: [groupRow] }
    );
    withClient.mockImplementation(async (_env, operation) => operation({ query } as unknown as Client));

    await expect(
      new PostgresAcademicGroupRepository(env).studentsForGroup("ME0017-001", user, "20262")
    ).rejects.toMatchObject({
      code: "GROUP_FORBIDDEN",
      message: "El grupo no está asignado al usuario."
    });
    expect(query).toHaveBeenCalledTimes(2);
  });

  it("stores structurally valid incomplete drafts for the authorized group", async () => {
    const updatedAt = new Date("2026-10-15T02:00:00.000Z");
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [groupRow] })
      .mockResolvedValueOnce({ rows: [{ teacher_id: "DOCENTE-1" }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ version: 1, updated_at: updatedAt }] })
      .mockResolvedValueOnce({ rows: [] });
    withClient.mockImplementation(async (_env, operation) => operation({ query } as unknown as Client));
    const payload: ProyectoPayload = {
      idGrupo: "ME0017-001",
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
      listaProyectos: []
    };

    const saved = await new PostgresProjectRepository(env).saveDraft(payload, projectActor);

    expect(saved).toMatchObject({ estado: "Borrador", version: 1, payload });
    expect(query).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO cntxt.project_drafts"), expect.any(Array));
  });

  it("lists only drafts linked to the authenticated teacher in the current periods", async () => {
    const updatedAt = new Date("2026-10-15T02:00:00.000Z");
    const query = vi.fn(async (sql: string) =>
      sql.includes("teacher_auth_links")
        ? { rows: [{ teacher_id: "DOCENTE-1" }] }
        : { rows: [{ id_grupo: "ME0017-001", titulo: "Proyecto parcial", updated_at: updatedAt }] }
    );
    withClient.mockImplementation(async (_env, operation) => operation({ query } as unknown as Client));

    const drafts = await new PostgresProjectRepository(env).projectDraftsForUser(projectActor);

    expect(query).toHaveBeenCalledWith(expect.stringContaining("teacher_auth_links"), [projectActor.id, "20262"]);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("ANY($3::text[])"), ["20262", "20262", ["DOCENTE-1"]]);
    expect(drafts).toEqual([
      {
        idGrupo: "ME0017-001",
        titulo: "Proyecto parcial",
        fechaActualizacion: updatedAt.toISOString()
      }
    ]);
  });

  it("does not list email-matched drafts when the authenticated teacher has no explicit link", async () => {
    const query = vi.fn(async () => ({ rows: [] }));
    withClient.mockImplementation(async (_env, operation) => operation({ query } as unknown as Client));

    const drafts = await new PostgresProjectRepository(env).projectDraftsForUser(projectActor);

    expect(drafts).toEqual([]);
    expect(query).toHaveBeenCalledOnce();
    expect(query).toHaveBeenCalledWith(expect.stringContaining("teacher_auth_links"), [projectActor.id, "20262"]);
  });

  it("deletes the draft in the same transaction when the project is finalized", async () => {
    const payload: ProyectoPayload = {
      idGrupo: "ME0017-001",
      autorizacionDatos: true,
      titulo: "Proyecto",
      enunciado: "Enunciado",
      listaIras: ["ira-1"],
      listaEvidenciasProducto: ["ep"],
      listaEvidenciasDesempeno: ["ed"],
      ModalidadMuestra: "modal",
      detalleModalidadMuestra: "Detalle",
      listaLineasInvest: ["linea"],
      listaAgendaCteiEx: ["agenda"],
      listaProyectos: [
        {
          numeroProyecto: 1,
          titulo: "Equipo 1",
          contexto: ["contexto"],
          esPia: false,
          integraciones: [],
          estudiantes: [{ identificacion: "123", equipoNumero: 1 }]
        }
      ]
    };
    const query = vi.fn(async (sql: string) => {
      if (sql.includes("teacher_auth_links")) return { rows: [{ teacher_id: "DOCENTE-1" }] };
      if (sql.includes("FROM cntxt.academic_groups g") && sql.includes("FOR SHARE OF g")) {
        return { rows: [groupRow] };
      }
      if (sql.includes("SELECT category, item_id, catalog_item_name")) {
        return {
          rows: [
            { category: "product_evidence", item_id: "ep", catalog_item_name: "Producto", group_inv: "" },
            { category: "performance_evidence", item_id: "ed", catalog_item_name: "Desempeño", group_inv: "" },
            { category: "sample_modality", item_id: "modal", catalog_item_name: "Muestra", group_inv: "" },
            { category: "research_line", item_id: "linea", catalog_item_name: "Línea", group_inv: "A" },
            { category: "agenda", item_id: "agenda", catalog_item_name: "Agenda", group_inv: "" },
            { category: "project_context", item_id: "contexto", catalog_item_name: "Contexto", group_inv: "" }
          ]
        };
      }
      if (sql.includes("SELECT e.student_id FROM cntxt.enrollments e")) {
        return { rows: [{ student_id: "123" }] };
      }
      if (sql.includes("SELECT version FROM cntxt.classroom_projects")) return { rows: [] };
      if (sql.includes("INSERT INTO cntxt.classroom_projects")) return { rows: [{ version: 1 }] };
      if (sql.includes("SELECT ira_id, ura_id, era_id, ira_indicator")) {
        return { rows: [{ ira_id: "ira-1", ura_id: "ura-1", era_id: "era-1", ira_indicator: "Indicador" }] };
      }
      if (sql.includes("INSERT INTO cntxt.") || sql.includes("DELETE FROM cntxt.project_drafts")) {
        return { rows: [] };
      }
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) return { rows: [] };
      if (sql.includes("pg_advisory_xact_lock")) return { rows: [] };
      if (sql.includes("INSERT INTO cntxt.periods")) return { rows: [] };
      throw new Error(`Unexpected query: ${sql}`);
    });
    withClient.mockImplementation(async (_env, operation) => operation({ query } as unknown as Client));

    const result = await new PostgresProjectRepository(env).saveProject(payload, projectActor);

    const deleteDraftIndex = query.mock.calls.findIndex(([sql]) => sql.includes("DELETE FROM cntxt.project_drafts"));
    const commitIndex = query.mock.calls.findIndex(([sql]) => sql === "COMMIT");
    expect(result).toMatchObject({ updated: false, version: 1 });
    expect(deleteDraftIndex).toBeGreaterThan(-1);
    expect(commitIndex).toBeGreaterThan(deleteDraftIndex);
  });
});
