import { FirestoreClient, toFirestore } from "../firestore/client";
import type { Env } from "../env";

type Cell = string | number | boolean | null;
type SheetRows = Cell[][];

const stringValue = (value: Cell | undefined): string => String(value ?? "").trim();
const nonEmpty = (value: Cell | undefined): boolean => stringValue(value) !== "";

const readValues = async (firestore: FirestoreClient, spreadsheetId: string, range: string): Promise<SheetRows> => {
  const token = await firestore.accessTokenFor("https://www.googleapis.com/auth/spreadsheets.readonly");
  const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`, {
    headers: { authorization: `Bearer ${token}` }
  });
  if (!response.ok) throw new Error(`Google Sheets rechazó ${range} (${response.status}). Comparte la hoja con la cuenta de servicio.`);
  const body = await response.json() as { values?: SheetRows };
  return body.values ?? [];
};

const readWorkbookRows = async (firestore: FirestoreClient, spreadsheetId: string): Promise<SheetRows[]> => {
  const token = await firestore.accessTokenFor("https://www.googleapis.com/auth/spreadsheets.readonly");
  const metadataResponse = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties.title`, {
    headers: { authorization: `Bearer ${token}` }
  });
  if (!metadataResponse.ok) throw new Error(`Google Sheets rechazó el libro ${spreadsheetId} (${metadataResponse.status}). Comparte la hoja con la cuenta de servicio del Worker.`);
  const metadata = await metadataResponse.json() as { sheets?: Array<{ properties?: { title?: string } }> };
  const title = metadata.sheets?.[0]?.properties?.title ?? "";
  return title ? [await readValues(firestore, spreadsheetId, title)] : [];
};

const rowsAsObjects = (rows: SheetRows): Array<Record<string, Cell>> => {
  const headers = (rows[0] ?? []).map((header) => stringValue(header));
  return rows.slice(1).filter((row) => row.some(nonEmpty)).map((row) => Object.fromEntries(headers.map((header, index) => [header, row[index] ?? ""])));
};

const catalog = (rows: SheetRows, includeGroup = false): Array<Record<string, string>> => rowsAsObjects(rows)
  .filter((row) => nonEmpty(row.id))
  .map((row) => ({ id: stringValue(row.id), nombre: stringValue(row.nombre), ...(includeGroup ? { grupoInv: stringValue(row.grupoInv) } : {}) }));

const expectedEnrollmentHeaders = [
  "Periodo", "CodigoEstudiante", "TipoDeIdentificacion", "Identificacion", "ApellidosDeEstudiante", "NombresDeEstudiante", "Email", "EmailInstitucional", "TelefonoEstudiante", "CelularEstudiante", "DireccionEstudiante", "EstadoDeEstudiante", "Programa", "Convenio", "Departamento", "CodigoInterno", "Asignatura", "AsignaturaSinonimo", "Grupo", "Jornada", "EstadoDeAsignatura", "Horario", "IdentificacionDocente", "ApellidosDeDocente", "NombresDeDocente", "EmailDocente", "EmailInstitucionalDocente"
];

const studentHeaders = [
  "CodigoEstudiante", "TipoDeIdentificacion", "Identificacion", "ApellidosDeEstudiante", "NombresDeEstudiante", "Email", "EmailInstitucional", "TelefonoEstudiante", "CelularEstudiante", "DireccionEstudiante", "EstadoDeEstudiante", "Programa", "Convenio", "Departamento", "EstadoDeAsignatura"
];

export const buildEnrollmentGroups = (rows: SheetRows, period: string, synchronizedAt: Date): Map<string, Record<string, unknown>> => {
  const objects = rowsAsObjects(rows);
  const groups = new Map<string, Record<string, unknown>>();
  for (const row of objects) {
    if (stringValue(row.Periodo) !== period) continue;
    const codigoInterno = stringValue(row.CodigoInterno);
    const numeroGrupo = stringValue(row.Grupo);
    if (!codigoInterno || !numeroGrupo) throw new Error("Una fila de matrícula no tiene CodigoInterno o Grupo.");
    const synonym = stringValue(row.AsignaturaSinonimo);
    const codigoCursoFuncional = synonym.split(" - ")[0]?.trim() || codigoInterno;
    const idGrupo = `${codigoCursoFuncional}-${numeroGrupo}`;
    const current = groups.get(idGrupo) ?? {
      periodo: Number(period), idGrupo, codigoCursoFuncional, numeroGrupo,
      curso: { codigoInterno, asignatura: stringValue(row.Asignatura), asignaturaSinonimo: synonym, jornada: stringValue(row.Jornada), horario: stringValue(row.Horario) },
      docente: { identificacionDocente: stringValue(row.IdentificacionDocente), apellidosDeDocente: stringValue(row.ApellidosDeDocente), nombresDeDocente: stringValue(row.NombresDeDocente), emailDocente: stringValue(row.EmailDocente), emailInstitucionalDocente: stringValue(row.EmailInstitucionalDocente) },
      estudiantes: [], totalEstudiantes: 0, sincronizacion: { fuente: "Google Sheets API", fecha: synchronizedAt }
    };
    const students = current.estudiantes as Array<Record<string, string>>;
    if (stringValue(row.Identificacion) && !students.some((student) => student.Identificacion === stringValue(row.Identificacion))) {
      students.push(Object.fromEntries(studentHeaders.map((header) => [header, stringValue(row[header])])))
    }
    current.totalEstudiantes = students.length;
    groups.set(idGrupo, current);
  }
  return groups;
};

const syncCatalogs = async (firestore: FirestoreClient, env: Env): Promise<number> => {
  const sheets = [
    ["EvidenciaProducto", false], ["EvidenciaDesempeno", false], ["ModalidadMuestra", false], ["LineaInvestigacion", true], ["ctei+ex", false], ["contextoProyectos", false]
  ] as const;
  const values = await Promise.all(sheets.map(async ([name]) => [name, await readValues(firestore, env.GOOGLE_SHEETS_INFO_ID, name)] as const));
  const byName = new Map(values);
  const document = {
    evidenciasProducto: catalog(byName.get("EvidenciaProducto") ?? []),
    evidenciasDesempeno: catalog(byName.get("EvidenciaDesempeno") ?? []),
    modalidadesMuestra: catalog(byName.get("ModalidadMuestra") ?? []),
    lineasInvestigacion: catalog(byName.get("LineaInvestigacion") ?? [], true),
    agendaCteiEx: catalog(byName.get("ctei+ex") ?? []),
    contextoProyectos: catalog(byName.get("contextoProyectos") ?? []),
    sincronizacion: { fuente: "Google Sheets API", archivo: "Info_PB", fecha: new Date() }
  };
  const encoded = toFirestore(document);
  if (!("mapValue" in encoded)) throw new Error("No fue posible serializar catálogos.");
  await firestore.patchDocument("configuracion_cf/catalogos", encoded.mapValue.fields);
  return values.length;
};

const syncEnrollments = async (firestore: FirestoreClient, env: Env): Promise<number> => {
  const rows = await readValues(firestore, env.GOOGLE_SHEETS_ENROLLMENTS_ID, env.GOOGLE_SHEETS_ENROLLMENTS_TAB);
  const headers = (rows[0] ?? []).map((header) => stringValue(header));
  if (headers.join("\u0000") !== expectedEnrollmentHeaders.join("\u0000")) throw new Error("La hoja de matrículas no coincide con las 27 columnas esperadas.");
  const groups = buildEnrollmentGroups(rows, env.PERIODO_MATRICULAS, new Date());
  for (const [idGrupo, group] of groups) {
    const encoded = toFirestore(group);
    if (!("mapValue" in encoded)) throw new Error(`No fue posible serializar ${idGrupo}.`);
    await firestore.patchDocument(`matriculas_cf/${encodeURIComponent(env.PERIODO_MATRICULAS)}/grupos/${encodeURIComponent(idGrupo)}`, encoded.mapValue.fields);
  }
  return groups.size;
};

const normalizeHeader = (value: Cell): string => stringValue(value).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");

const curriculumRows = (rows: SheetRows): Array<Record<string, string>> => {
  const courseCodes = rows[0] ?? [];
  const parameterRows = new Map<string, Cell[]>();
  for (const row of rows.slice(1)) {
    const parameter = normalizeHeader(row[0] ?? null);
    if (parameter) parameterRows.set(parameter, row);
  }

  const nameRow = parameterRows.get("nombrecurso") ?? parameterRows.get("nombre");
  const unitRow = parameterRows.get("unidadresultadoaprendizaje") ?? parameterRows.get("unidadresultadodeaprendizaje") ?? parameterRows.get("unidad");
  const result: Array<Record<string, string>> = [];
  for (let column = 1; column < courseCodes.length; column += 1) {
    const codigo = stringValue(courseCodes[column]);
    if (!codigo) continue;
    for (const [parameter, row] of parameterRows) {
      if (!parameter.startsWith("ira") || !nonEmpty(row[column])) continue;
      result.push({
        codigo,
        nombre: stringValue(nameRow?.[column]),
        unidad: stringValue(unitRow?.[column]),
        iraId: stringValue(row[0]),
        indicador: stringValue(row[column])
      });
    }
    if (!result.some((row) => row.codigo === codigo)) {
      result.push({ codigo, nombre: stringValue(nameRow?.[column]), unidad: stringValue(unitRow?.[column]), iraId: "", indicador: "" });
    }
  }
  return result;
};

export const buildCurricula = (sources: SheetRows[]): Map<string, Record<string, unknown>> => {
  const curricula = new Map<string, Record<string, unknown>>();
  for (const rows of sources) {
    for (const row of curriculumRows(rows)) {
      if (!row.codigo) continue;
      const curriculum = curricula.get(row.codigo) ?? {
        codigo_curso: row.codigo,
        nombre: row.nombre,
        unidad_resultado_aprendizaje: row.unidad,
        unidades_didacticas: [],
        iras: []
      };
      if (!String(curriculum.nombre ?? "") && row.nombre) curriculum.nombre = row.nombre;
      if (!String(curriculum.unidad_resultado_aprendizaje ?? "") && row.unidad) curriculum.unidad_resultado_aprendizaje = row.unidad;
      const iras = curriculum.iras as Array<{ id: string; indicador: string }>;
      if (row.indicador && !iras.some((ira) => ira.id === (row.iraId || row.indicador) || ira.indicador === row.indicador)) {
        iras.push({ id: row.iraId || String(iras.length + 1), indicador: row.indicador });
      }
      curricula.set(row.codigo, curriculum);
    }
  }
  return curricula;
};

const syncCurricula = async (firestore: FirestoreClient, env: Env): Promise<number> => {
  const spreadsheetIds = env.GOOGLE_SHEETS_CURRICULUM_IDS.split(",").map((value) => value.trim()).filter(Boolean);
  if (spreadsheetIds.length !== 3) throw new Error("Se requieren exactamente tres libros en GOOGLE_SHEETS_CURRICULUM_IDS.");
  const sources = (await Promise.all(spreadsheetIds.map((id) => readWorkbookRows(firestore, id)))).flat();
  const curricula = buildCurricula(sources);
  if (!curricula.size) throw new Error("No se encontraron filas curriculares válidas en los tres libros de Google Sheets.");
  for (const [code, curriculum] of curricula) {
    const encoded = toFirestore({ ...curriculum, sincronizacion: { fuente: "Google Sheets API", fecha: new Date() } });
    if (!("mapValue" in encoded)) throw new Error(`No fue posible serializar el currículo ${code}.`);
    await firestore.patchDocument(`curriculos_cf/${encodeURIComponent(code)}`, encoded.mapValue.fields);
  }
  return curricula.size;
};

export const syncSheetsToCf = async (env: Env): Promise<{ catalogs: number; groups: number; curricula: number }> => {
  const firestore = new FirestoreClient(env);
  const catalogs = await syncCatalogs(firestore, env);
  const groups = await syncEnrollments(firestore, env);
  const curricula = await syncCurricula(firestore, env);
  return { catalogs, groups, curricula };
};