import { describe, expect, it } from "vitest";
import type { Catalogos, ProyectoPayload } from "@cntxt/shared";
import {
  normalizeProjectDraftPayload,
  parseProjectPayload,
  ProjectValidationError,
  validateProjectPayload
} from "../../../src/domain/projects/project-policy";

const catalogs: Catalogos = {
  EvidenciasProducto: [{ id: "ep", nombre: "Producto" }],
  EvidenciasDesempeno: [{ id: "ed", nombre: "Desempeño" }],
  ModalidadesMuestra: [{ id: "modal", nombre: "Muestra" }],
  LineasInvestigacion: [{ id: "linea", nombre: "Línea" }],
  AgendaCTEIEx: [{ id: "agenda", nombre: "Agenda" }],
  ContextoProyectos: [{ id: "contexto", nombre: "Contexto" }]
};

const validPayload: ProyectoPayload = {
  idGrupo: "EA0350-101",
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

describe("project domain policy", () => {
  it("accepts valid catalog references and enrolled students", () => {
    expect(() => validateProjectPayload(validPayload, catalogs, new Set(["123"]))).not.toThrow();
  });

  it("rejects duplicate and unregistered students with diagnostics", () => {
    const firstTeam = validPayload.listaProyectos[0];
    if (!firstTeam) throw new Error("Expected the project fixture to contain a team.");
    const invalid: ProyectoPayload = {
      ...validPayload,
      listaProyectos: [
        {
          ...firstTeam,
          estudiantes: [
            { identificacion: "999", equipoNumero: 1 },
            { identificacion: "999", equipoNumero: 1 }
          ]
        }
      ]
    };
    expect(() => validateProjectPayload(invalid, catalogs, new Set(["123"]))).toThrow(ProjectValidationError);
  });

  it("strips student identifiers from drafts without data consent", () => {
    const draft = normalizeProjectDraftPayload({ ...validPayload, autorizacionDatos: false }, validPayload.idGrupo);
    expect(draft.listaProyectos[0]?.estudiantes).toEqual([]);
  });

  it("rejects malformed draft payloads and group mismatches", () => {
    expect(() => normalizeProjectDraftPayload(validPayload, "OTHER-GROUP")).toThrow(ProjectValidationError);
    expect(() =>
      normalizeProjectDraftPayload({ ...validPayload, listaProyectos: "invalid" }, validPayload.idGrupo)
    ).toThrow(ProjectValidationError);
  });

  it("parses a registration payload and rejects invalid expected versions", () => {
    expect(parseProjectPayload(validPayload)).toEqual(validPayload);
    expect(() => parseProjectPayload({ ...validPayload, expectedVersion: 0 })).toThrow(ProjectValidationError);
  });
});
