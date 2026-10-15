import { describe, expect, it } from "vitest";
import { normalizeProjectDraftPayload, validateProjectPayload, ValidationError } from "../src/validation";
import type { Catalogos, ProyectoPayload } from "../src/domain";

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
  listaProyectos: [{
    numeroProyecto: 1,
    titulo: "Equipo 1",
    contexto: ["contexto"],
    esPia: false,
    integraciones: [],
    estudiantes: [{ identificacion: "123", equipoNumero: 1 }]
  }]
};

describe("validateProjectPayload", () => {
  it("accepts a valid project", () => {
    expect(() => validateProjectPayload(validPayload, catalogs, new Set(["123"]))).not.toThrow();
  });

  it("rejects duplicate students and unregistered students", () => {
    const invalid: ProyectoPayload = {
      ...validPayload,
      listaProyectos: [{
        numeroProyecto: 1,
        titulo: "Equipo 1",
        contexto: ["contexto"],
        esPia: false,
        integraciones: [],
        estudiantes: [{ identificacion: "999", equipoNumero: 1 }, { identificacion: "999", equipoNumero: 1 }]
      }]
    };
    expect(() => validateProjectPayload(invalid, catalogs, new Set(["123"]))).toThrow(ValidationError);
  });
});

describe("normalizeProjectDraftPayload", () => {
  it("accepts incomplete required fields and strips student data until consent is given", () => {
    const draft = normalizeProjectDraftPayload({
      ...validPayload,
      autorizacionDatos: false,
      titulo: "",
      enunciado: "",
      listaIras: [],
      listaProyectos: [{
        ...validPayload.listaProyectos[0],
        estudiantes: [{ identificacion: "123", equipoNumero: 1 }]
      }]
    }, validPayload.idGrupo);

    expect(draft.titulo).toBe("");
    expect(draft.listaIras).toEqual([]);
    expect(draft.listaProyectos[0]?.estudiantes).toEqual([]);
  });

  it("rejects malformed payloads and group mismatches", () => {
    expect(() => normalizeProjectDraftPayload(validPayload, "OTHER-GROUP")).toThrow(ValidationError);
    expect(() => normalizeProjectDraftPayload({ ...validPayload, listaProyectos: "invalid" }, validPayload.idGrupo))
      .toThrow(ValidationError);
  });
});
