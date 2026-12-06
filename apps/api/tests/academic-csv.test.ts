import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ACADEMIC_CSV_HEADERS, readAcademicCsv } from "../src/infrastructure/academic-csv-reader";

let directory = "";

const makeRow = (values: Partial<Record<(typeof ACADEMIC_CSV_HEADERS)[number], string>>): string[] =>
  ACADEMIC_CSV_HEADERS.map((header) => values[header] ?? "");

const encode = (row: string[], delimiter: string): string =>
  row.map((value) => (/["\r\n,;]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value)).join(delimiter);

const writeCsv = async (content: string): Promise<string> => {
  directory = await mkdtemp(join(tmpdir(), "cntxt-csv-test-"));
  const path = join(directory, "institutional.csv");
  await writeFile(path, content, "utf8");
  return path;
};

afterEach(async () => {
  if (directory) await rm(directory, { recursive: true, force: true });
  directory = "";
});

describe("institutional CSV parser", () => {
  it.each([",", ";"])("streams UTF-8 rows with delimiter %s and quoted values", async (delimiter) => {
    const row = makeRow({
      Periodo: "20262",
      Identificacion: "001024",
      ApellidosDeEstudiante: "Muñoz, O'Neil",
      NombresDeEstudiante: "Ana María",
      Email: "personal@example.test",
      TelefonoEstudiante: "555-0101",
      CelularEstudiante: "555-0102",
      DireccionEstudiante: "Calle 1",
      EmailDocente: "personal-teacher@example.test",
      Programa: "Programa A",
      Departamento: "Departamento A",
      Asignatura: "Diseño; análisis avanzado",
      Grupo: "001"
    });
    const path = await writeCsv(
      `\uFEFF${encode([...ACADEMIC_CSV_HEADERS], delimiter)}\r\n${encode(row, delimiter)}\r\n`
    );
    const records: Array<Record<string, string>> = [];
    for await (const record of readAcademicCsv(path)) records.push(record);

    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      Periodo: "20262",
      Identificacion: "001024",
      ApellidosDeEstudiante: "Muñoz, O'Neil",
      NombresDeEstudiante: "Ana María",
      Programa: "Programa A",
      Departamento: "Departamento A",
      Asignatura: "Diseño; análisis avanzado",
      Grupo: "001"
    });
    expect(records[0]).not.toHaveProperty("Email");
    expect(records[0]).not.toHaveProperty("TelefonoEstudiante");
    expect(records[0]).not.toHaveProperty("CelularEstudiante");
    expect(records[0]).not.toHaveProperty("DireccionEstudiante");
    expect(records[0]).not.toHaveProperty("EmailDocente");
  });

  it("rejects missing and reordered institutional headers", async () => {
    const headers = [...ACADEMIC_CSV_HEADERS].reverse();
    const path = await writeCsv(`${encode(headers, ",")}\n`);
    await expect(async () => {
      for await (const _record of readAcademicCsv(path)) void _record;
    }).rejects.toThrow(/27 encabezados institucionales exactos/);
  });

  it("reports malformed CSV records with a source row number", async () => {
    const row = makeRow({ Periodo: "20262", Identificacion: "001024" });
    const csv = `${encode([...ACADEMIC_CSV_HEADERS], ",")}\n${encode(row, ",")}\n"unterminated`;
    const path = await writeCsv(csv);
    await expect(async () => {
      for await (const _record of readAcademicCsv(path)) void _record;
    }).rejects.toThrow(/fila 3/);
  });

  it("rejects a header-only file", async () => {
    const path = await writeCsv(encode([...ACADEMIC_CSV_HEADERS], ","));
    await expect(async () => {
      for await (const _record of readAcademicCsv(path)) void _record;
    }).rejects.toThrow(/no contiene filas académicas/);
  });
});
