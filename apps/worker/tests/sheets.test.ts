import { describe, expect, it } from "vitest";
import { curriculumIraKey } from "@cntxt/shared";
import { buildCurricula, buildEnrollmentGroups } from "../src/sync/sheets";

const headers = [
  "Periodo", "CodigoEstudiante", "TipoDeIdentificacion", "Identificacion", "ApellidosDeEstudiante", "NombresDeEstudiante", "Email", "EmailInstitucional", "TelefonoEstudiante", "CelularEstudiante", "DireccionEstudiante", "EstadoDeEstudiante", "Programa", "Convenio", "Departamento", "CodigoInterno", "Asignatura", "AsignaturaSinonimo", "Grupo", "Jornada", "EstadoDeAsignatura", "Horario", "IdentificacionDocente", "ApellidosDeDocente", "NombresDeDocente", "EmailDocente", "EmailInstitucionalDocente"
];

const row = (identificacion: string, nombres: string): string[] => [
  "20262", `2026${identificacion}`, "Cédula de Ciudadanía", identificacion, "APELLIDO", nombres, "personal@example.com", "institucional@pascualbravo.edu.co", "", "", "", "Matriculado", "PROGRAMA PRUEBA", "", "DEPARTAMENTO PRUEBA", "TEST-COURSE", "ASIGNATURA DE PRUEBA", "", "001", "DIURNA", "Matriculada", "Horario de prueba", "TEST-TEACHER", "APELLIDO DOCENTE", "NOMBRE DOCENTE", "docente@example.com", "docente@pascualbravo.edu.co"
];

describe("Sheets enrollment mapping", () => {
  it("preserves group and student identifiers as text for relational import", () => {
    const groups = buildEnrollmentGroups([headers, row("101", "JULIO CESAR"), row("102", "DAVID")], "20262");
    const group = groups.get("TEST-COURSE-001");

    expect(group?.totalEstudiantes).toBe(2);
    expect(group?.numeroGrupo).toBe("001");
    expect(group?.codigoCursoFuncional).toBe("TEST-COURSE");
    expect(group?.docente).toMatchObject({
      identificacionDocente: "TEST-TEACHER",
      emailDocenteInstitucional: "docente@pascualbravo.edu.co"
    });
    expect((group?.estudiantes as Array<Record<string, string>>)[0]).toMatchObject({
      Identificacion: "101",
      NombresDeEstudiante: "JULIO CESAR",
      EstadoDeAsignatura: "Matriculada"
    });
    expect((group?.estudiantes as Array<Record<string, string>>)[0]).not.toHaveProperty("Email");
  });

  it("keeps the course name separate from its optional display synonym", () => {
    const enrollment = row("101", "JULIO CESAR");
    enrollment[16] = "Diseño mecánico";
    enrollment[17] = "ME0017 - Diseño mecánico";
    const group = buildEnrollmentGroups([headers, enrollment], "20262").get("ME0017-001");

    expect(group?.curso).toMatchObject({
      nombreCurso: "Diseño mecánico",
      nombreCursoSinonimo: "ME0017 - Diseño mecánico"
    });
  });

  it("rejects enrollment rows with no canonical subject name", () => {
    const missingName = row("101", "JULIO CESAR");
    missingName[16] = "";
    expect(() => buildEnrollmentGroups([headers, missingName], "20262"))
      .toThrow(/Asignatura vacía en la fuente de matrículas/);
  });

  it("rejects enrollment rows missing an identifying key", () => {
    const missingStudentId = row("", "SIN IDENTIFICACION");
    expect(() => buildEnrollmentGroups([headers, missingStudentId], "20262")).toThrow(/identificación de estudiante/);
  });

  it("keeps a group and its enrollments when source rows assign different teachers", () => {
    const otherTeacher = row("102", "DAVID");
    otherTeacher[22] = "999";
    const group = buildEnrollmentGroups([headers, row("101", "JULIO CESAR"), otherTeacher], "20262").get("TEST-COURSE-001");

    expect(group?.totalEstudiantes).toBe(2);
    expect(group?.docente).toMatchObject({ identificacionDocente: "", emailDocenteInstitucional: "" });
  });

  it("leaves teacher contact blank when one teacher ID has conflicting contact data", () => {
    const otherGroup = row("103", "ESTUDIANTE");
    otherGroup[18] = "002";
    otherGroup[26] = "different@pascualbravo.edu.co";
    const groups = buildEnrollmentGroups([headers, row("101", "JULIO CESAR"), otherGroup], "20262");
    expect(groups.get("TEST-COURSE-001")?.docente).toMatchObject({ emailDocenteInstitucional: "" });
    expect(groups.get("TEST-COURSE-002")?.docente).toMatchObject({ emailDocenteInstitucional: "" });
  });

  it("keeps an empty teacher email and reconciles it when another row has one", () => {
    const missingEmail = row("101", "ESTUDIANTE");
    missingEmail[25] = "";
    missingEmail[26] = "";
    const completedEmail = row("102", "OTRO ESTUDIANTE");
    const group = buildEnrollmentGroups([headers, missingEmail, completedEmail], "20262").get("TEST-COURSE-001");

    expect(group?.docente).toMatchObject({ emailDocenteInstitucional: "docente@pascualbravo.edu.co" });

    completedEmail[22] = "";
    const unassigned = buildEnrollmentGroups([headers, completedEmail], "20262").get("TEST-COURSE-001");
    expect(unassigned?.docente).toMatchObject({ identificacionDocente: "", emailDocenteInstitucional: "docente@pascualbravo.edu.co" });
  });

  it("does not use EmailDocente when EmailInstitucionalDocente is blank", () => {
    const noInstitutionalEmail = row("101", "ESTUDIANTE");
    noInstitutionalEmail[26] = "";
    const group = buildEnrollmentGroups([headers, noInstitutionalEmail], "20262").get("TEST-COURSE-001");

    expect(group?.docente).toMatchObject({ emailDocenteInstitucional: "" });
  });

  it("retains groups with no teacher identity or email for later correction", () => {
    const incomplete = row("101", "ESTUDIANTE");
    incomplete[22] = "";
    incomplete[25] = "";
    incomplete[26] = "";
    const group = buildEnrollmentGroups([headers, incomplete], "20262").get("TEST-COURSE-001");

    expect(group?.idGrupo).toBe("TEST-COURSE-001");
    expect(group?.docente).toMatchObject({ identificacionDocente: "", emailDocenteInstitucional: "" });
  });

  it("retains all enrollments when rows disagree about the group's teacher", () => {
    const first = row("101", "ESTUDIANTE");
    const second = row("102", "OTRO ESTUDIANTE");
    second[22] = "OTHER-TEACHER";
    const group = buildEnrollmentGroups([headers, first, second], "20262").get("TEST-COURSE-001");

    expect(group?.totalEstudiantes).toBe(2);
    expect(group?.docente).toMatchObject({ identificacionDocente: "", emailDocenteInstitucional: "" });
  });
});

describe("Sheets curriculum mapping", () => {
  it("groups course rows and IRA records under their URA and ERA hierarchy", () => {
    const curricula = buildCurricula([
      [["codigoCurso", "ME0017", "ME0018"], ["nombreCurso", "Diseño mecánico", "Dinámica"], ["unidadResultadoAprendizaje", "Diseño", "Movimiento"], ["URA", "", ""], ["IRA 1", "Diseñar soluciones mecánicas", "Evaluar movimiento"], ["IRA 2", "Evaluar prototipos", "Modelar sistemas"]],
      [["codigoCurso", "ME0017"], ["nombreCurso", "Diseño mecánico"], ["IRA 3", "Validar prototipos"]],
      []
    ]);
    expect(curricula.get("ME0017")).toMatchObject({
      codigoCurso: "ME0017",
      nombre: "Diseño mecánico",
      unidadResultadoAprendizaje: "Diseño",
      uras: [{ id: "URA", eras: [{ id: "ERA", iras: [{ codigo: "IRA 1" }, { codigo: "IRA 2" }] }] }]
    });
    expect(curricula.get("ME0018")?.iras).toHaveLength(2);
  });

  it("uses only the first occurrence of a duplicated course code", () => {
    const curricula = buildCurricula([[
      ["codigoCurso", "EA0376", "EA0376"],
      ["nombreCurso", "Currículo original", "Currículo duplicado"],
      ["URA 1", "Resultado original", "Resultado distinto"],
      ["ERA 1", "Resultado específico original", "Resultado específico distinto"],
      ["IRA A", "Indicador original", "Indicador distinto"]
    ]]);

    expect(curricula.get("EA0376")).toMatchObject({
      nombre: "Currículo original",
      uras: [{
        nombre: "Resultado original",
        eras: [{ nombre: "Resultado específico original", iras: [{ indicador: "Indicador original" }] }]
      }]
    });
  });

  it("keeps repeated IRA labels distinct beneath separate ERAs", () => {
    const curriculum = buildCurricula([[
      ["codigoCurso", "EA0376"],
      ["nombreCurso", "Curso de prueba"],
      ["URA 1", "Resultado general"],
      ["ERA 1", "Primer resultado específico"],
      ["IRA A", "Primer indicador"],
      ["ERA 2", "Segundo resultado específico"],
      ["IRA A", "Segundo indicador"]
    ]]).get("EA0376");

    expect(curriculum?.iras.map((ira) => ira.id)).toEqual([
      curriculumIraKey("URA 1", "ERA 1", "IRA A"),
      curriculumIraKey("URA 1", "ERA 2", "IRA A")
    ]);
    expect(curriculum?.uras[0]?.eras.map((era) => era.iras[0]?.indicador)).toEqual([
      "Primer indicador", "Segundo indicador"
    ]);
  });

  it("rejects contradictory indicators within the first course occurrence", () => {
    expect(() => buildCurricula([[
      ["codigoCurso", "EA0376"],
      ["URA 1", "Resultado general"],
      ["ERA 1", "Resultado específico"],
      ["IRA A", "Primer indicador"],
      ["IRA A", "Indicador en conflicto"]
    ]])).toThrow(/IRA contradictorio dentro de la misma URA\/ERA/);
  });
});
