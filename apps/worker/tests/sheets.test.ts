import { describe, expect, it } from "vitest";
import { buildCurricula, buildEnrollmentGroups } from "../src/sync/sheets";

const headers = [
  "Periodo", "CodigoEstudiante", "TipoDeIdentificacion", "Identificacion", "ApellidosDeEstudiante", "NombresDeEstudiante", "Email", "EmailInstitucional", "TelefonoEstudiante", "CelularEstudiante", "DireccionEstudiante", "EstadoDeEstudiante", "Programa", "Convenio", "Departamento", "CodigoInterno", "Asignatura", "AsignaturaSinonimo", "Grupo", "Jornada", "EstadoDeAsignatura", "Horario", "IdentificacionDocente", "ApellidosDeDocente", "NombresDeDocente", "EmailDocente", "EmailInstitucionalDocente"
];

const row = (identificacion: string, nombres: string): string[] => [
  "20262", `2026${identificacion}`, "Cédula de Ciudadanía", identificacion, "APELLIDO", nombres, "personal@example.com", "institucional@pascualbravo.edu.co", "", "", "", "Matriculado", "MECÁNICA", "", "MECÁNICA", "ME0017", "DISEÑO MECANICO 1", "", "001", "NOCTURNA", "Matriculada", "Jueves: 18:00 - 20:00", "1128391052", "ROMO ARANGO", "SEBASTIAN ANDRES", "romo1128@gmail.com", "institucional@pascualbravo.edu.co"
];

describe("Sheets enrollment mapping", () => {
  it("keeps students and metadata in the isolated group contract", () => {
    const synchronizedAt = new Date("2026-09-30T12:00:00.000Z");
    const groups = buildEnrollmentGroups([headers, row("101", "JULIO CESAR"), row("102", "DAVID")], "20262", synchronizedAt);
    const group = groups.get("ME0017-001");

    expect(group?.totalEstudiantes).toBe(2);
    expect(group?.sincronizacion).toEqual({ fuente: "Google Sheets API", fecha: synchronizedAt });
    expect((group?.estudiantes as Array<Record<string, string>>)[0]).toMatchObject({
      Identificacion: "101",
      NombresDeEstudiante: "JULIO CESAR",
      Departamento: "MECÁNICA",
      EstadoDeAsignatura: "Matriculada"
    });
  });
});

describe("Sheets curriculum mapping", () => {
  it("groups course rows and IRA records using the legacy curriculum contract", () => {
    const curricula = buildCurricula([
      [["codigoCurso", "ME0017", "ME0018"], ["nombreCurso", "Diseño mecánico", "Dinámica"], ["unidadResultadoAprendizaje", "Diseño", "Movimiento"], ["URA", "", ""], ["IRA 1", "Diseñar soluciones mecánicas", "Evaluar movimiento"], ["IRA 2", "Evaluar prototipos", "Modelar sistemas"]],
      [["codigoCurso", "ME0017"], ["nombreCurso", "Diseño mecánico"], ["IRA 3", "Validar prototipos"]],
      []
    ]);
    expect(curricula.get("ME0017")).toMatchObject({ codigo_curso: "ME0017", nombre: "Diseño mecánico", unidad_resultado_aprendizaje: "Diseño", iras: [{ id: "IRA 1" }, { id: "IRA 2" }, { id: "IRA 3" }] });
    expect(curricula.get("ME0018")).toMatchObject({ codigo_curso: "ME0018", nombre: "Dinámica", iras: [{ id: "IRA 1" }, { id: "IRA 2" }] });
  });
});
