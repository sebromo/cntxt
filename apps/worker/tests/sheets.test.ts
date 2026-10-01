import { describe, expect, it } from "vitest";
import { buildEnrollmentGroups } from "../src/sync/sheets";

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
