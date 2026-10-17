import { afterEach, describe, expect, it, vi } from "vitest";
import type { BackendEnv } from "../src/env";

const mocks = vi.hoisted(() => ({ query: vi.fn() }));

vi.mock("../src/db/postgres", () => ({
  withClient: async (_env: BackendEnv, operation: (client: { query: typeof mocks.query }) => Promise<unknown>) =>
    operation({ query: mocks.query })
}));
vi.mock("../src/google/service-account", () => ({
  googleAccessToken: vi.fn(async () => "test-token")
}));

import { inspectSheetsSeed } from "../src/sync/sheets";

const enrollmentHeaders = [
  "Periodo", "CodigoEstudiante", "TipoDeIdentificacion", "Identificacion", "ApellidosDeEstudiante", "NombresDeEstudiante", "Email", "EmailInstitucional", "TelefonoEstudiante", "CelularEstudiante", "DireccionEstudiante", "EstadoDeEstudiante", "Programa", "Convenio", "Departamento", "CodigoInterno", "Asignatura", "AsignaturaSinonimo", "Grupo", "Jornada", "EstadoDeAsignatura", "Horario", "IdentificacionDocente", "ApellidosDeDocente", "NombresDeDocente", "EmailDocente", "EmailInstitucionalDocente"
];
const workbookTabs = ["DepartamentoElectrica", "DepartamentoMecanica"];
const curriculumRows: Record<string, string[][]> = {
  DepartamentoElectrica: [
    ["codigoCurso", "EA0626"],
    ["nombreCurso", "Curso eléctrico"],
    ["unidadResultadoAprendizaje", "Resultado eléctrico"],
    ["URA 1", "Resultado general eléctrico"],
    ["ERA 1", "Resultado específico eléctrico"],
    ["IRA 1_A", "Indicador eléctrico"]
  ],
  DepartamentoMecanica: [
    ["codigoCurso", "ME0017"],
    ["nombreCurso", "Diseño mecánico"],
    ["unidadResultadoAprendizaje", "Resultado mecánico"],
    ["URA 1", "Resultado general mecánico"],
    ["ERA 1", "Resultado específico mecánico"],
    ["IRA 1_A", "Indicador mecánico"]
  ]
};

const env = {
  ALLOWED_ORIGIN: "http://localhost:5173",
  GOOGLE_ALLOWED_DOMAIN: "pascualbravo.edu.co",
  GOOGLE_CLIENT_ID: "test-client",
  GOOGLE_SERVICE_ACCOUNT_JSON: "{}",
  PERIODO_MATRICULAS: "20262",
  PERIODO_OPERATIVO: "20262",
  ENVIRONMENT: "test",
  GOOGLE_SHEETS_INFO_ID: "info-book",
  GOOGLE_SHEETS_ENROLLMENTS_ID: "enrollment-book",
  GOOGLE_SHEETS_ENROLLMENTS_TAB: "Hoja1",
  GOOGLE_SHEETS_CURRICULUM_IDS: "curriculum-book"
} as BackendEnv;

const enrollmentValues: Record<string, string> = {
  A: "20262", D: "student-1", E: "Apellido", F: "Nombre", P: "TEST-COURSE",
  Q: "Asignatura de prueba", R: "", S: "001", T: "DIURNA", V: "Horario",
  W: "", X: "", Y: "", AA: ""
};

const response = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json" }
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("curriculum workbook source loading", () => {
  it("reads every tab in a single configured workbook", async () => {
    mocks.query.mockResolvedValue({ rows: [{ catalogs: "0", groups: "0", students: "0", curricula: "0" }] });
    const requestedCurriculumTabs: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const url = new URL(input instanceof Request ? input.url : input.toString());
      if (url.pathname === "/v4/spreadsheets/curriculum-book") {
        return response({ sheets: workbookTabs.map((title) => ({ properties: { title } })) });
      }
      if (url.pathname.includes("/spreadsheets/enrollment-book/values:batchGet")) {
        const ranges = url.searchParams.getAll("ranges");
        return response({ valueRanges: ranges.map((range) => {
          const column = range.slice(range.lastIndexOf("!") + 1).match(/^[A-Z]+/)?.[0] ?? "";
          return { values: [[enrollmentValues[column] ?? ""]] };
        }) });
      }
      if (url.pathname.includes("/spreadsheets/enrollment-book/values/")) {
        return response({ values: [enrollmentHeaders] });
      }
      if (url.pathname.includes("/spreadsheets/info-book/values/")) {
        return response({ values: [["id", "nombre", "grupoInv"], ["1", "Catálogo de prueba", ""]] });
      }
      if (url.pathname.includes("/spreadsheets/curriculum-book/values/")) {
        const title = decodeURIComponent(url.pathname.split("/values/")[1] ?? "");
        requestedCurriculumTabs.push(title);
        return response({ values: curriculumRows[title] ?? [] });
      }
      return response({ error: { message: "Unexpected mocked Sheets request." } }, 500);
    }));

    const result = await inspectSheetsSeed(env);

    expect(result.sourceCounts).toMatchObject({ groups: 1, students: 1, curricula: 2 });
    expect(requestedCurriculumTabs).toEqual(workbookTabs);
  });
});
