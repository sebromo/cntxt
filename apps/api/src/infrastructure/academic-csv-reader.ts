import { createReadStream } from "node:fs";
import { parse as parseCsv } from "csv-parse";
import { parse as parseCsvSync } from "csv-parse/sync";

export const ACADEMIC_CSV_HEADERS = [
  "Periodo",
  "CodigoEstudiante",
  "TipoDeIdentificacion",
  "Identificacion",
  "ApellidosDeEstudiante",
  "NombresDeEstudiante",
  "Email",
  "EmailInstitucional",
  "TelefonoEstudiante",
  "CelularEstudiante",
  "DireccionEstudiante",
  "EstadoDeEstudiante",
  "Programa",
  "Convenio",
  "Departamento",
  "CodigoInterno",
  "Asignatura",
  "AsignaturaSinonimo",
  "Grupo",
  "Jornada",
  "EstadoDeAsignatura",
  "Horario",
  "IdentificacionDocente",
  "ApellidosDeDocente",
  "NombresDeDocente",
  "EmailDocente",
  "EmailInstitucionalDocente"
] as const;

export const ACADEMIC_CSV_IMPORT_HEADERS = [
  "Periodo",
  "CodigoEstudiante",
  "Identificacion",
  "ApellidosDeEstudiante",
  "NombresDeEstudiante",
  "EmailInstitucional",
  "Programa",
  "Departamento",
  "CodigoInterno",
  "Asignatura",
  "AsignaturaSinonimo",
  "Grupo",
  "Jornada",
  "EstadoDeAsignatura",
  "Horario",
  "IdentificacionDocente",
  "ApellidosDeDocente",
  "NombresDeDocente",
  "EmailInstitucionalDocente"
] as const;

export type AcademicCsvRow = Record<string, string>;

const HEADER_SAMPLE_BYTES = 64 * 1024;
const MAX_RECORD_BYTES = 16 * 1024;
const delimiters = [",", ";"] as const;
const importHeaders = new Set<string>(ACADEMIC_CSV_IMPORT_HEADERS);

const readHeaderSample = async (path: string): Promise<string> => {
  const chunks: Buffer[] = [];
  let length = 0;
  const stream = createReadStream(path, { start: 0, end: HEADER_SAMPLE_BYTES - 1 });
  for await (const chunk of stream) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    chunks.push(buffer);
    length += buffer.length;
  }
  if (length === 0) throw new Error("El archivo CSV está vacío.");
  const sample = Buffer.concat(chunks, length).toString("utf8");
  if (sample.includes("\u0000") || sample.includes("\uFFFD")) {
    throw new Error("El archivo debe estar codificado como UTF-8 de texto.");
  }
  return sample;
};

const detectDelimiter = (sample: string): string => {
  const valid = delimiters.filter((delimiter) => {
    try {
      const records = parseCsvSync(sample, {
        bom: true,
        delimiter,
        relax_column_count: true,
        skip_empty_lines: true,
        to_line: 1
      }) as string[][];
      return (
        records[0]?.length === ACADEMIC_CSV_HEADERS.length &&
        records[0].every((value, index) => value?.trim() === ACADEMIC_CSV_HEADERS[index])
      );
    } catch {
      return false;
    }
  });
  const delimiter = valid[0];
  if (valid.length !== 1 || !delimiter) {
    throw new Error("El CSV debe usar los 27 encabezados institucionales exactos y delimitador coma o punto y coma.");
  }
  return delimiter;
};

export async function* readAcademicCsv(path: string): AsyncGenerator<AcademicCsvRow> {
  const sample = await readHeaderSample(path);
  const delimiter = detectDelimiter(sample);
  const parser = createReadStream(path).pipe(
    parseCsv({
      bom: true,
      columns: (headers) => {
        if (
          headers.length !== ACADEMIC_CSV_HEADERS.length ||
          headers.some((value, index) => value.trim() !== ACADEMIC_CSV_HEADERS[index])
        ) {
          throw new Error("El archivo cambió mientras se procesaba o sus encabezados no coinciden.");
        }
        return headers.map((header) => {
          const name = header.trim();
          return importHeaders.has(name) ? name : false;
        });
      },
      delimiter,
      max_record_size: MAX_RECORD_BYTES,
      skip_empty_lines: true,
      trim: true
    })
  );

  let rows = 0;
  try {
    for await (const record of parser) {
      rows += 1;
      yield record as AcademicCsvRow;
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Error de formato CSV.";
    throw new Error(`No se pudo leer el CSV cerca de la fila ${rows + 2}: ${detail}`, { cause: error });
  }
  if (rows === 0) throw new Error("El CSV no contiene filas académicas.");
}
