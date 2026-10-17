import type { BackendEnv } from "../env";
import { googleAccessToken } from "../google/service-account";
import { HttpError } from "../errors";
import { withClient } from "../db/postgres";
import { curriculumIraKey, type Curriculo, type Ura } from "@cntxt/shared";
import type { Client } from "pg";

type Cell = string | number | boolean | null;
type SheetRows = Cell[][];

const SPREADSHEETS_SCOPE = "https://www.googleapis.com/auth/spreadsheets.readonly";
const stringValue = (value: Cell | undefined): string => String(value ?? "").trim();
const nonEmpty = (value: Cell | undefined): boolean => stringValue(value) !== "";
const expectedEnrollmentHeaders = [
  "Periodo", "CodigoEstudiante", "TipoDeIdentificacion", "Identificacion", "ApellidosDeEstudiante", "NombresDeEstudiante", "Email", "EmailInstitucional", "TelefonoEstudiante", "CelularEstudiante", "DireccionEstudiante", "EstadoDeEstudiante", "Programa", "Convenio", "Departamento", "CodigoInterno", "Asignatura", "AsignaturaSinonimo", "Grupo", "Jornada", "EstadoDeAsignatura", "Horario", "IdentificacionDocente", "ApellidosDeDocente", "NombresDeDocente", "EmailDocente", "EmailInstitucionalDocente"
];
const studentMasterHeaders = ["NombresDeEstudiante", "ApellidosDeEstudiante"] as const;
const catalogSheets = [
  ["EvidenciaProducto", "product_evidence", false],
  ["EvidenciaDesempeno", "performance_evidence", false],
  ["ModalidadMuestra", "sample_modality", false],
  ["LineaInvestigacion", "research_line", true],
  ["ctei+ex", "agenda", false],
  ["contextoProyectos", "project_context", false]
] as const;

interface CatalogRow {
  category: string;
  itemId: string;
  name: string;
  groupInv: string;
}

interface EnrollmentGroup {
  period: string;
  groupId: string;
  courseCode: string;
  internalCode: string;
  courseName: string;
  courseAlias: string;
  groupNumber: string;
  shift: string;
  schedule: string;
  teacherId: string;
  teacherFirstName: string;
  teacherLastName: string;
  teacherInstitutionalEmail: string;
  teacherAssignmentConflict: boolean;
  teacherDataConflict: boolean;
  students: Array<Record<string, string>>;
}

interface TeacherSourceData {
  institutionalEmail: string;
  firstName: string;
  lastName: string;
  conflicts: Set<"institutionalEmail" | "firstName" | "lastName">;
}

interface CurriculumRow {
  code: string;
  sourceColumn: number;
  name: string;
  unit: string;
  kind: "ura" | "era" | "ira";
  uraId: string;
  uraDescription: string;
  uraOrdinal: number;
  eraId: string;
  eraDescription: string;
  eraOrdinal: number;
  iraId: string;
  indicator: string;
  iraOrdinal: number;
}

interface CurriculumIraSource {
  indicator: string;
  ordinal: number;
}

interface CurriculumEraSource {
  description: string;
  ordinal: number;
  iras: Map<string, CurriculumIraSource>;
}

interface CurriculumUraSource {
  description: string;
  ordinal: number;
  eras: Map<string, CurriculumEraSource>;
}

interface CurriculumSource {
  name: string;
  learningOutcome: string;
  uras: Map<string, CurriculumUraSource>;
}

const retryingFetch = async (url: string, init: RequestInit): Promise<Response> => {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(url, init);
      if (response.ok || (response.status < 500 && response.status !== 429) || attempt === 2) return response;
    } catch (error) {
      lastError = error;
      if (attempt === 2) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt));
  }
  throw lastError ?? new Error("Google Sheets request did not return a response.");
};

const sheetRequest = async (
  env: BackendEnv,
  spreadsheetId: string,
  range?: string
): Promise<Response> => {
  const token = await googleAccessToken(env, SPREADSHEETS_SCOPE);
  const endpoint = range === undefined
    ? `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties.title`
    : `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`;
  return retryingFetch(endpoint, { headers: { authorization: `Bearer ${token}` } });
};

const readValues = async (env: BackendEnv, spreadsheetId: string, range: string): Promise<SheetRows> => {
  const response = await sheetRequest(env, spreadsheetId, range);
  if (!response.ok) {
    throw new HttpError(502, "SHEETS_READ_FAILED", `Google Sheets rechazó la lectura solicitada (HTTP ${response.status}).`);
  }
  const body = await response.json() as { values?: SheetRows };
  return body.values ?? [];
};

const readEnrollmentRows = async (env: BackendEnv): Promise<SheetRows> => {
  const tab = `'${env.GOOGLE_SHEETS_ENROLLMENTS_TAB.replace(/'/g, "''")}'`;
  const headerRows = await readValues(
    env,
    env.GOOGLE_SHEETS_ENROLLMENTS_ID,
    `${tab}!A1:AA1`
  );
  const headers = headerRows[0] ?? [];
  if (headers.map(stringValue).join("\u0000") !== expectedEnrollmentHeaders.join("\u0000")) {
    throw new Error("La hoja de matrículas no coincide con las 27 columnas esperadas.");
  }

  const columnIndexes: Record<string, number> = {
    A: 0, D: 3, E: 4, F: 5, P: 15, Q: 16, R: 17, S: 18,
    T: 19, V: 21, W: 22, X: 23, Y: 24, AA: 26
  };
  const columns = Object.keys(columnIndexes);
  const query = new URLSearchParams();
  for (const column of columns) query.append("ranges", `${tab}!${column}2:${column}`);
  query.set("fields", "valueRanges(values)");
  const token = await googleAccessToken(env, SPREADSHEETS_SCOPE);
  const endpoint = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(env.GOOGLE_SHEETS_ENROLLMENTS_ID)}/values:batchGet?${query}`;
  const response = await retryingFetch(endpoint, { headers: { authorization: `Bearer ${token}` } });
  if (!response.ok) {
    throw new HttpError(502, "SHEETS_READ_FAILED", `Google Sheets rechazó la lectura de matrículas (HTTP ${response.status}).`);
  }
  const body = await response.json() as { valueRanges?: Array<{ values?: Cell[][] }> };
  const valueRanges = body.valueRanges ?? [];
  if (valueRanges.length !== columns.length) {
    throw new Error("La lectura selectiva de columnas de matrícula está incompleta.");
  }
  const rowCount = Math.max(0, ...valueRanges.map((range) => range.values?.length ?? 0));
  const rows = Array.from({ length: rowCount }, () => Array<Cell>(expectedEnrollmentHeaders.length).fill(""));
  for (const [rangeIndex, range] of valueRanges.entries()) {
    const columnIndex = columnIndexes[columns[rangeIndex] ?? ""];
    if (columnIndex === undefined) throw new Error("La respuesta de matrículas tiene columnas inesperadas.");
    for (const [rowIndex, values] of (range.values ?? []).entries()) {
      const row = rows[rowIndex];
      if (row) row[columnIndex] = values[0] ?? "";
    }
  }
  return [headers, ...rows];
};

const readWorkbookRows = async (env: BackendEnv, spreadsheetId: string): Promise<SheetRows[]> => {
  const response = await sheetRequest(env, spreadsheetId);
  if (!response.ok) {
    throw new HttpError(502, "SHEETS_READ_FAILED", `Google Sheets rechazó un libro curricular (HTTP ${response.status}).`);
  }
  const metadata = await response.json() as { sheets?: Array<{ properties?: { title?: string } }> };
  const titles = metadata.sheets?.map((sheet) => sheet.properties?.title ?? "").filter(Boolean) ?? [];
  if (titles.length === 0) throw new Error("El libro curricular no contiene hojas con nombre.");
  return Promise.all(titles.map((title) => readValues(env, spreadsheetId, title)));
};

const rowsAsObjects = (rows: SheetRows): Array<Record<string, Cell>> => {
  const headers = (rows[0] ?? []).map(stringValue);
  if (new Set(headers).size !== headers.length) {
    throw new Error("Una hoja contiene encabezados duplicados.");
  }
  return rows.slice(1).filter((row) => row.some(nonEmpty)).map((row) =>
    Object.fromEntries(headers.map((header, index) => [header, row[index] ?? ""]))
  );
};

const readCatalogs = async (env: BackendEnv): Promise<CatalogRow[]> => {
  const sheets = await Promise.all(catalogSheets.map(async ([name, category]) => ({
    name,
    category,
    rows: await readValues(env, env.GOOGLE_SHEETS_INFO_ID, name)
  })));
  const results: CatalogRow[] = [];
  for (const sheet of sheets) {
    const rows = rowsAsObjects(sheet.rows);
    const seen = new Set<string>();
    for (const row of rows) {
      const itemId = stringValue(row.id);
      if (!itemId) continue;
      if (seen.has(itemId)) throw new Error(`El catálogo ${sheet.name} tiene IDs duplicados.`);
      const name = stringValue(row.nombre);
      if (!name) throw new Error(`El catálogo ${sheet.name} contiene un elemento sin nombre.`);
      seen.add(itemId);
      results.push({
        category: sheet.category,
        itemId,
        name,
        groupInv: sheet.category === "research_line" ? stringValue(row.grupoInv) : ""
      });
    }
  }
  return results;
};

const groupKey = (group: EnrollmentGroup): string => `${group.period}\u0000${group.groupId}`;

const enrollmentGroups = (rows: SheetRows, period: string): Map<string, EnrollmentGroup> => {
  const headers = (rows[0] ?? []).map(stringValue);
  if (headers.join("\u0000") !== expectedEnrollmentHeaders.join("\u0000")) {
    throw new Error("La hoja de matrículas no coincide con las 27 columnas esperadas.");
  }
  const groups = new Map<string, EnrollmentGroup>();
  const teachers = new Map<string, TeacherSourceData>();
  for (const row of rowsAsObjects(rows)) {
    if (stringValue(row.Periodo) !== period) continue;
    const internalCode = stringValue(row.CodigoInterno);
    const groupNumber = stringValue(row.Grupo);
    if (!internalCode || !groupNumber) throw new Error("Una fila de matrícula no tiene CodigoInterno o Grupo.");
    const alias = stringValue(row.AsignaturaSinonimo);
    const courseCode = alias.split(" - ")[0]?.trim() || internalCode;
    const idGroup = `${courseCode}-${groupNumber}`;
    const courseName = stringValue(row.Asignatura);
    if (!courseName) throw new Error(`El grupo ${idGroup} tiene Asignatura vacía en la fuente de matrículas.`);
    const teacherInstitutionalEmail = stringValue(row.EmailInstitucionalDocente).toLowerCase();
    const group: EnrollmentGroup = {
      period,
      groupId: idGroup,
      courseCode,
      internalCode,
      courseName,
      courseAlias: alias,
      groupNumber,
      shift: stringValue(row.Jornada),
      schedule: stringValue(row.Horario),
      teacherId: stringValue(row.IdentificacionDocente),
      teacherFirstName: stringValue(row.NombresDeDocente),
      teacherLastName: stringValue(row.ApellidosDeDocente),
      teacherInstitutionalEmail,
      teacherAssignmentConflict: false,
      teacherDataConflict: false,
      students: []
    };
    if (group.teacherId) {
      let teacher = teachers.get(group.teacherId);
      if (!teacher) {
        teacher = { institutionalEmail: "", firstName: "", lastName: "", conflicts: new Set() };
        teachers.set(group.teacherId, teacher);
      }
      for (const [field, value] of [
        ["institutionalEmail", group.teacherInstitutionalEmail],
        ["firstName", group.teacherFirstName],
        ["lastName", group.teacherLastName]
      ] as const) {
        if (!value || teacher.conflicts.has(field)) continue;
        if (teacher[field] && teacher[field] !== value) {
          teacher[field] = "";
          teacher.conflicts.add(field);
        } else {
          teacher[field] = value;
        }
      }
    }
    const key = groupKey(group);
    const current = groups.get(key);
    if (current && (
      current.courseCode !== group.courseCode ||
      current.groupNumber !== group.groupNumber
    )) {
      throw new Error(`La matrícula contiene información de grupo o docente contradictoria para ${idGroup}.`);
    }
    const target = current ?? group;
    const assignmentConflict = Boolean(current && (
      current.teacherAssignmentConflict ||
      (current.teacherId && group.teacherId && current.teacherId !== group.teacherId) ||
      (!current.teacherId && !group.teacherId && current.teacherInstitutionalEmail && group.teacherInstitutionalEmail && current.teacherInstitutionalEmail !== group.teacherInstitutionalEmail)
    ));
    if (assignmentConflict) {
      target.teacherAssignmentConflict = true;
      target.teacherId = "";
      target.teacherInstitutionalEmail = "";
      target.teacherFirstName = "";
      target.teacherLastName = "";
    } else if (!target.teacherAssignmentConflict) {
      if (!target.teacherId && group.teacherId) target.teacherId = group.teacherId;
      if (!target.teacherInstitutionalEmail && group.teacherInstitutionalEmail) target.teacherInstitutionalEmail = group.teacherInstitutionalEmail;
      if (!target.teacherFirstName && group.teacherFirstName) target.teacherFirstName = group.teacherFirstName;
      if (!target.teacherLastName && group.teacherLastName) target.teacherLastName = group.teacherLastName;
    }
    const studentId = stringValue(row.Identificacion);
    if (!studentId) throw new Error(`El grupo ${idGroup} contiene una matrícula sin identificación de estudiante.`);
    const student = {
      NombresDeEstudiante: stringValue(row.NombresDeEstudiante),
      ApellidosDeEstudiante: stringValue(row.ApellidosDeEstudiante),
      EstadoDeAsignatura: stringValue(row.EstadoDeAsignatura)
    };
    const duplicate = target.students.find((candidate) => candidate.Identificacion === studentId);
    if (duplicate && studentMasterHeaders.some((header) => duplicate[header] !== student[header])) {
      throw new Error(`La hoja tiene filas duplicadas contradictorias para una matrícula del grupo ${idGroup}.`);
    }
    if (!duplicate) {
      target.students.push({
        Identificacion: studentId,
        NombresDeEstudiante: student.NombresDeEstudiante ?? "",
        ApellidosDeEstudiante: student.ApellidosDeEstudiante ?? "",
        EstadoDeAsignatura: student.EstadoDeAsignatura ?? ""
      });
    }
    groups.set(key, target);
  }
  for (const group of groups.values()) {
    const teacher = teachers.get(group.teacherId);
    if (group.teacherAssignmentConflict) {
      group.teacherId = "";
      group.teacherInstitutionalEmail = "";
      group.teacherFirstName = "";
      group.teacherLastName = "";
    } else if (teacher) {
      group.teacherInstitutionalEmail = teacher.institutionalEmail;
      group.teacherFirstName = teacher.firstName;
      group.teacherLastName = teacher.lastName;
      group.teacherDataConflict = teacher.conflicts.size > 0;
    }
  }
  if (!groups.size) throw new Error(`No se encontraron grupos para el período ${period}.`);
  return groups;
};

const normalizeHeader = (value: Cell | undefined): string => stringValue(value)
  .toLowerCase()
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .replace(/[^a-z0-9]/g, "");

const curriculumRows = (rows: SheetRows): CurriculumRow[] => {
  const courseCodes = rows[0] ?? [];
  const parameterRows = rows.slice(1).map((row) => ({
    label: stringValue(row[0]),
    normalized: normalizeHeader(row[0]),
    row
  }));
  const nameRow = parameterRows.find(({ normalized }) => normalized === "nombrecurso" || normalized === "nombre")?.row;
  const unitRow = parameterRows.find(({ normalized }) =>
    ["unidadresultadoaprendizaje", "unidadresultadodeaprendizaje", "unidad"].includes(normalized)
  )?.row;
  const uraRows = parameterRows.filter(({ normalized }) => /^ura(?:[a-z0-9]+)?$/.test(normalized));
  const result: CurriculumRow[] = [];
  for (let column = 1; column < courseCodes.length; column += 1) {
    const code = stringValue(courseCodes[column]);
    if (!code) continue;
    const unit = stringValue(unitRow?.[column]);
    const uras = new Map<string, { description: string; ordinal: number }>();
    const eras = new Map<string, { uraId: string; eraId: string; description: string; ordinal: number }>();
    const iraRows: CurriculumRow[] = [];
    const addUra = (uraId: string, description: string): void => {
      const existing = uras.get(uraId);
      if (existing && existing.description && description && existing.description !== description) {
        throw new Error(`El curso ${code} tiene una URA contradictoria.`);
      }
      uras.set(uraId, {
        description: existing?.description || description,
        ordinal: existing?.ordinal ?? uras.size
      });
    };
    const addEra = (uraId: string, eraId: string, description: string): void => {
      const key = curriculumIraKey(uraId, eraId, "");
      const existing = eras.get(key);
      if (existing && existing.description && description && existing.description !== description) {
        throw new Error(`La hoja tiene una ERA contradictoria para ${code} (${uraId}/${eraId}).`);
      }
      eras.set(key, {
        uraId,
        eraId,
        description: existing?.description || description,
        ordinal: existing?.ordinal ?? [...eras.values()].filter((era) => era.uraId === uraId).length
      });
    };

    let currentUraId = uraRows[0]?.label || "URA";
    let currentUraDescription = stringValue(uraRows[0]?.row[column]) || (uraRows.length ? "" : unit);
    let currentEraId = "ERA";
    let currentEraDescription = "";
    addUra(currentUraId, currentUraDescription);
    for (const { label, normalized, row } of parameterRows) {
      if (/^ura(?:[a-z0-9]+)?$/.test(normalized)) {
        currentUraId = label || "URA";
        currentUraDescription = stringValue(row[column]);
        currentEraId = "ERA";
        currentEraDescription = "";
        addUra(currentUraId, currentUraDescription);
        continue;
      }
      if (/^era(?:[a-z0-9]+)?$/.test(normalized)) {
        currentEraId = label || "ERA";
        currentEraDescription = stringValue(row[column]);
        addUra(currentUraId, currentUraDescription);
        addEra(currentUraId, currentEraId, currentEraDescription);
        continue;
      }
      if (!/^ira[a-z0-9]+$/.test(normalized) || !nonEmpty(row[column])) continue;
      addUra(currentUraId, currentUraDescription);
      addEra(currentUraId, currentEraId, currentEraDescription);
      iraRows.push({
        code,
        sourceColumn: column,
        name: stringValue(nameRow?.[column]),
        unit,
        kind: "ira",
        uraId: currentUraId,
        uraDescription: currentUraDescription,
        uraOrdinal: uras.get(currentUraId)?.ordinal ?? 0,
        eraId: currentEraId,
        eraDescription: currentEraDescription,
        eraOrdinal: eras.get(curriculumIraKey(currentUraId, currentEraId, ""))?.ordinal ?? 0,
        iraId: label,
        indicator: stringValue(row[column]),
        iraOrdinal: iraRows.length
      });
    }
    if (uraRows.length === 0 && unit) addUra("URA", unit);
    result.push(...[...uras.entries()].map(([uraId, ura]) => ({
      code,
      sourceColumn: column,
      name: stringValue(nameRow?.[column]),
      unit,
      kind: "ura" as const,
      uraId,
      uraDescription: ura.description,
      uraOrdinal: ura.ordinal,
      eraId: "",
      eraDescription: "",
      eraOrdinal: 0,
      iraId: "",
      indicator: "",
      iraOrdinal: 0
    })));
    result.push(...[...eras.values()].map((era) => ({
      code,
      sourceColumn: column,
      name: stringValue(nameRow?.[column]),
      unit,
      kind: "era" as const,
      uraId: era.uraId,
      uraDescription: uras.get(era.uraId)?.description ?? "",
      uraOrdinal: uras.get(era.uraId)?.ordinal ?? 0,
      eraId: era.eraId,
      eraDescription: era.description,
      eraOrdinal: era.ordinal,
      iraId: "",
      indicator: "",
      iraOrdinal: 0
    })));
    result.push(...iraRows);
  }
  return result;
};

const curriculaFromSources = (sources: SheetRows[]): Map<string, CurriculumSource> => {
  const curricula = new Map<string, CurriculumSource>();
  for (const rows of sources) {
    const occurrences = new Map<number, CurriculumRow[]>();
    for (const row of curriculumRows(rows)) {
      const occurrence = occurrences.get(row.sourceColumn) ?? [];
      occurrence.push(row);
      occurrences.set(row.sourceColumn, occurrence);
    }
    for (const occurrence of occurrences.values()) {
      const firstRow = occurrence[0];
      if (!firstRow || curricula.has(firstRow.code)) continue;
      const curriculum: CurriculumSource = { name: "", learningOutcome: "", uras: new Map() };
      for (const row of occurrence) {
        if (!curriculum.name && row.name) curriculum.name = row.name;
        if (!curriculum.learningOutcome && row.unit) curriculum.learningOutcome = row.unit;
        let ura = curriculum.uras.get(row.uraId);
        if (!ura) {
          ura = { description: row.uraDescription, ordinal: curriculum.uras.size, eras: new Map() };
          curriculum.uras.set(row.uraId, ura);
        } else if (!ura.description && row.uraDescription) {
          ura.description = row.uraDescription;
        } else if (ura.description && row.uraDescription && ura.description !== row.uraDescription) {
          throw new Error(`El curso ${row.code} tiene una URA contradictoria.`);
        }
        if (row.kind === "era" || row.kind === "ira") {
          let era = ura.eras.get(row.eraId);
          if (!era) {
            era = { description: row.eraDescription, ordinal: ura.eras.size, iras: new Map() };
            ura.eras.set(row.eraId, era);
          } else if (!era.description && row.eraDescription) {
            era.description = row.eraDescription;
          } else if (era.description && row.eraDescription && era.description !== row.eraDescription) {
            throw new Error(`El curso ${row.code} tiene una ERA contradictoria.`);
          }
          if (row.kind === "ira") {
            const existing = era.iras.get(row.iraId);
            if (existing && existing.indicator !== row.indicator) {
              throw new Error(`El curso ${row.code} tiene un IRA contradictorio dentro de la misma URA/ERA.`);
            }
            if (!existing) {
              era.iras.set(row.iraId, { indicator: row.indicator, ordinal: era.iras.size });
            }
          }
        }
      }
      curricula.set(firstRow.code, curriculum);
    }
  }
  if (!curricula.size) throw new Error("No se encontraron currículos válidos en las fuentes configuradas.");
  return curricula;
};

const insertMany = async (
  client: Client,
  table: string,
  columns: string[],
  rows: unknown[][],
  onConflict: string
): Promise<void> => {
  if (!rows.length) return;
  const batchSize = Math.max(1, Math.floor(60_000 / columns.length));
  for (let offset = 0; offset < rows.length; offset += batchSize) {
    const batch = rows.slice(offset, offset + batchSize);
    const values: unknown[] = [];
    const tuples = batch.map((row) => `(${row.map((value) => {
      values.push(value);
      return `$${values.length}`;
    }).join(", ")})`);
    await client.query(
      `INSERT INTO ${table} (${columns.join(", ")}) VALUES ${tuples.join(", ")} ${onConflict}`,
      values
    );
  }
};

const importCatalogs = async (client: Client, catalogs: CatalogRow[]): Promise<number> => {
  await client.query("UPDATE cntxt.catalog_items SET active = false");
  await insertMany(client, "cntxt.catalog_items", ["category", "item_id", "catalog_item_name", "group_inv", "active"], catalogs.map((item) => [
    item.category, item.itemId, item.name, item.groupInv, true
  ]), `ON CONFLICT (category, item_id) DO UPDATE SET
    catalog_item_name = EXCLUDED.catalog_item_name, group_inv = EXCLUDED.group_inv, active = true, updated_at = now()`);
  return catalogs.length;
};

const importEnrollments = async (
  client: Client,
  groups: Map<string, EnrollmentGroup>
): Promise<{ groups: number; students: number }> => {
  const values = [...groups.values()];
  const period = values[0]?.period;
  if (!period) throw new Error("La sincronización no contiene un período.");
  await client.query("INSERT INTO cntxt.periods (period_id) VALUES ($1) ON CONFLICT (period_id) DO UPDATE SET active = true", [period]);
  await client.query("UPDATE cntxt.academic_groups SET active = false WHERE period_id = $1", [period]);
  await client.query("UPDATE cntxt.enrollments SET active = false WHERE period_id = $1", [period]);

  const courseRows = [...new Map(values.map((group) => [group.courseCode, group])).values()];
  await insertMany(client, "cntxt.courses", ["course_code", "internal_code", "course_name", "course_alias", "active"], courseRows.map((course) => [
    course.courseCode, course.internalCode, course.courseName, course.courseAlias, true
  ]), `ON CONFLICT (course_code) DO UPDATE SET
    internal_code = EXCLUDED.internal_code,
    course_name = EXCLUDED.course_name,
    course_alias = EXCLUDED.course_alias,
    active = true, updated_at = now()`);

  const teacherRows = [...new Map(values
    .filter((group) => group.teacherId !== "")
    .map((group) => [group.teacherId, group])).values()];
  await insertMany(client, "cntxt.teachers", ["teacher_id", "teacher_email_institutional", "teacher_first_name", "teacher_last_name", "active"], teacherRows.map((teacher) => [
    teacher.teacherId, teacher.teacherInstitutionalEmail, teacher.teacherFirstName, teacher.teacherLastName, true
  ]), `ON CONFLICT (teacher_id) DO UPDATE SET
    teacher_email_institutional = EXCLUDED.teacher_email_institutional, teacher_first_name = EXCLUDED.teacher_first_name,
    teacher_last_name = EXCLUDED.teacher_last_name, active = true, updated_at = now()`);

  await insertMany(client, "cntxt.academic_groups", [
    "period_id", "group_id", "course_code", "teacher_id", "group_number",
    "teacher_email_institutional_snapshot", "teacher_first_name_snapshot", "teacher_last_name_snapshot",
    "schedule", "shift", "active"
  ], values.map((group) => [
    group.period, group.groupId, group.courseCode, group.teacherId || null, group.groupNumber,
    group.teacherInstitutionalEmail, group.teacherFirstName, group.teacherLastName,
    group.schedule, group.shift, true
  ]), `ON CONFLICT (period_id, group_id) DO UPDATE SET
    course_code = EXCLUDED.course_code, teacher_id = EXCLUDED.teacher_id,
    teacher_email_institutional_snapshot = EXCLUDED.teacher_email_institutional_snapshot,
    teacher_first_name_snapshot = EXCLUDED.teacher_first_name_snapshot,
    teacher_last_name_snapshot = EXCLUDED.teacher_last_name_snapshot,
    group_number = EXCLUDED.group_number, schedule = EXCLUDED.schedule,
    shift = EXCLUDED.shift, active = true, updated_at = now()`);

  const studentRecords = new Map<string, Record<string, string>>();
  const enrollmentRows: unknown[][] = [];
  for (const group of values) {
    for (const student of group.students) {
      const studentId = student.Identificacion ?? "";
      const previous = studentRecords.get(studentId);
      if (previous && studentMasterHeaders.some((header) => previous[header] !== student[header])) {
        throw new Error("La fuente de matrícula contiene información contradictoria para un estudiante.");
      }
      studentRecords.set(studentId, student);
      enrollmentRows.push([group.period, group.groupId, studentId, student.EstadoDeAsignatura ?? "", true]);
    }
  }
  const students = [...studentRecords.entries()];
  await insertMany(client, "cntxt.students", [
    "student_id", "student_first_name", "student_last_name"
  ], students.map(([studentId, student]) => [
    studentId, student.NombresDeEstudiante ?? "", student.ApellidosDeEstudiante ?? ""
  ]), `ON CONFLICT (student_id) DO UPDATE SET
    student_first_name = EXCLUDED.student_first_name, student_last_name = EXCLUDED.student_last_name, updated_at = now()`);

  const deduplicatedEnrollments = new Map(enrollmentRows.map((row) => [`${row[0]}\0${row[1]}\0${row[2]}`, row]));
  const enrollments = [...deduplicatedEnrollments.values()];
  await insertMany(client, "cntxt.enrollments", [
    "period_id", "group_id", "student_id", "course_status", "active"
  ], enrollments, `ON CONFLICT (period_id, group_id, student_id) DO UPDATE SET
    course_status = EXCLUDED.course_status, active = true, updated_at = now()`);
  return { groups: values.length, students: students.length };
};

const importCurricula = async (
  client: Client,
  curricula: Map<string, CurriculumSource>
): Promise<number> => {
  await client.query("UPDATE cntxt.curricula SET active = false");
  const courseRows = [...curricula.keys()].map((code) => [
    code, "", "", "", true
  ]);
  await insertMany(client, "cntxt.courses", ["course_code", "internal_code", "course_name", "course_alias", "active"], courseRows,
    `ON CONFLICT (course_code) DO UPDATE SET active = true, updated_at = now()`);
  await insertMany(client, "cntxt.curricula", ["course_code", "curriculum_name", "learning_outcome", "active"], [...curricula.entries()].map(([code, curriculum]) => [
    code, curriculum.name, curriculum.learningOutcome, true
  ]), `ON CONFLICT (course_code) DO UPDATE SET
    curriculum_name = EXCLUDED.curriculum_name, learning_outcome = EXCLUDED.learning_outcome,
    active = true, updated_at = now()`);
  await client.query("UPDATE cntxt.curriculum_uras SET active = false");
  await client.query("UPDATE cntxt.curriculum_eras SET active = false");
  await client.query("UPDATE cntxt.curriculum_iras SET active = false");

  const uraRows: unknown[][] = [];
  const eraRows: unknown[][] = [];
  const iraRows: unknown[][] = [];
  for (const [courseCode, curriculum] of curricula) {
    for (const [uraId, ura] of curriculum.uras) {
      uraRows.push([courseCode, uraId, ura.description, ura.ordinal, true]);
      for (const [eraId, era] of ura.eras) {
        eraRows.push([courseCode, uraId, eraId, era.description, era.ordinal, true]);
        for (const [iraId, ira] of era.iras) {
          iraRows.push([courseCode, uraId, eraId, iraId, ira.indicator, ira.ordinal, true]);
        }
      }
    }
  }
  await insertMany(client, "cntxt.curriculum_uras",
    ["course_code", "ura_id", "description", "ordinal", "active"], uraRows,
    `ON CONFLICT (course_code, ura_id) DO UPDATE SET
      description = EXCLUDED.description, ordinal = EXCLUDED.ordinal, active = true`);
  await insertMany(client, "cntxt.curriculum_eras",
    ["course_code", "ura_id", "era_id", "description", "ordinal", "active"], eraRows,
    `ON CONFLICT (course_code, ura_id, era_id) DO UPDATE SET
      description = EXCLUDED.description, ordinal = EXCLUDED.ordinal, active = true`);
  await insertMany(client, "cntxt.curriculum_iras",
    ["course_code", "ura_id", "era_id", "ira_id", "ira_indicator", "ordinal", "active"], iraRows,
    `ON CONFLICT (course_code, ura_id, era_id, ira_id) DO UPDATE SET
      ira_indicator = EXCLUDED.ira_indicator, ordinal = EXCLUDED.ordinal, active = true`);
  return curricula.size;
};

export const buildEnrollmentGroups = (rows: SheetRows, period: string, _synchronizedAt = new Date()): Map<string, Record<string, unknown>> => {
  const result = new Map<string, Record<string, unknown>>();
  for (const group of enrollmentGroups(rows, period).values()) {
    result.set(group.groupId, {
      periodo: group.period,
      idGrupo: group.groupId,
      codigoCursoFuncional: group.courseCode,
      numeroGrupo: group.groupNumber,
      curso: {
        codigoInterno: group.internalCode,
        nombreCurso: group.courseName,
        nombreCursoSinonimo: group.courseAlias,
        jornada: group.shift,
        horario: group.schedule
      },
      docente: {
        identificacionDocente: group.teacherId,
        nombreDocente: group.teacherFirstName,
        apellidoDocente: group.teacherLastName,
        emailDocenteInstitucional: group.teacherInstitutionalEmail
      },
      estudiantes: group.students,
      totalEstudiantes: group.students.length
    });
  }
  return result;
};

const curriculumToApi = (code: string, curriculum: CurriculumSource): Curriculo => {
  const uras: Ura[] = [...curriculum.uras.entries()].map(([uraId, ura]) => ({
    id: uraId,
    nombre: ura.description,
    eras: [...ura.eras.entries()].map(([eraId, era]) => ({
      id: eraId,
      nombre: era.description,
      iras: [...era.iras.entries()].map(([iraId, ira]) => ({
        id: curriculumIraKey(uraId, eraId, iraId),
        codigo: iraId,
        uraId,
        eraId,
        uraNombre: ura.description,
        eraNombre: era.description,
        indicador: ira.indicator
      }))
    }))
  }));
  return {
    codigoCurso: code,
    nombre: curriculum.name,
    unidadResultadoAprendizaje: curriculum.learningOutcome,
    unidadesDidacticas: [],
    uras,
    iras: uras.flatMap((ura) => ura.eras.flatMap((era) => era.iras))
  };
};

export const buildCurricula = (sources: SheetRows[]): Map<string, Curriculo> => {
  const sourceData = curriculaFromSources(sources);
  return new Map([...sourceData.entries()].map(([code, curriculum]) => [code, curriculumToApi(code, curriculum)]));
};

interface SheetsSeed {
  catalogs: CatalogRow[];
  groups: Map<string, EnrollmentGroup>;
  curricula: Map<string, CurriculumSource>;
}

const readSheetsSeed = async (env: BackendEnv): Promise<SheetsSeed> => {
  const curriculumIds = env.GOOGLE_SHEETS_CURRICULUM_IDS.split(",").map((value) => value.trim()).filter(Boolean);
  if (curriculumIds.length === 0) throw new Error("Se requiere al menos un libro en GOOGLE_SHEETS_CURRICULUM_IDS.");
  const [catalogs, enrollmentRows, curriculumSources] = await Promise.all([
    readCatalogs(env),
    readEnrollmentRows(env),
    Promise.all(curriculumIds.map((id) => readWorkbookRows(env, id)))
  ]);
  return {
    catalogs,
    groups: enrollmentGroups(enrollmentRows, env.PERIODO_MATRICULAS),
    curricula: curriculaFromSources(curriculumSources.flat())
  };
};

export const inspectSheetsSeed = async (env: BackendEnv): Promise<{
  period: string;
  sourceCounts: { catalogs: number; groups: number; students: number; curricula: number };
  existingRows: { catalogs: string; groups: string; students: string; curricula: string };
  unassignedTeacherGroups: number;
  groupsWithTeacherDataConflicts: number;
}> => {
  const seed = await readSheetsSeed(env);
  const studentIds = new Set(
    [...seed.groups.values()].flatMap((group) => group.students.map((student) => student.Identificacion ?? ""))
  );
  const sourceCounts = {
    catalogs: seed.catalogs.length,
    groups: seed.groups.size,
    students: studentIds.size,
    curricula: seed.curricula.size
  };
  return withClient(env, async (client) => {
    const result = await client.query<{
      catalogs: string;
      groups: string;
      students: string;
      curricula: string;
    }>(`
      SELECT
        (SELECT count(*)::text FROM cntxt.catalog_items) AS catalogs,
        (SELECT count(*)::text FROM cntxt.academic_groups) AS groups,
        (SELECT count(*)::text FROM cntxt.students) AS students,
        (SELECT count(*)::text FROM cntxt.curricula) AS curricula
    `);
    const existingRows = result.rows[0];
    if (!existingRows) throw new Error("Could not inspect existing CNTXT seed data.");
    return {
      period: env.PERIODO_MATRICULAS,
      sourceCounts,
      existingRows,
      unassignedTeacherGroups: [...seed.groups.values()].filter((group) => !group.teacherId).length,
      groupsWithTeacherDataConflicts: [...seed.groups.values()].filter((group) => group.teacherDataConflict || group.teacherAssignmentConflict).length
    };
  });
};

export const syncSheetsToPostgres = async (env: BackendEnv): Promise<{
  catalogs: number;
  groups: number;
  students: number;
  curricula: number;
}> => {
  const startedAt = Date.now();
  let phase: "read_sheets" | "write_postgres" = "read_sheets";
  console.log("sheets_sync_started", { phase });
  try {
    const { catalogs, groups, curricula } = await readSheetsSeed(env);
    console.log("sheets_sync_source_loaded", {
      durationMs: Date.now() - startedAt,
      catalogs: catalogs.length,
      groups: groups.size,
      curricula: curricula.size
    });

    phase = "write_postgres";
    console.log("sheets_sync_database_write_started", { phase });
    const result = await withClient(env, async (client) => {
      await client.query("BEGIN");
      try {
        const catalogCount = await importCatalogs(client, catalogs);
        const enrollmentCounts = await importEnrollments(client, groups);
        const curriculumCount = await importCurricula(client, curricula);
        await client.query("COMMIT");
        return {
          catalogs: catalogCount,
          groups: enrollmentCounts.groups,
          students: enrollmentCounts.students,
          curricula: curriculumCount
        };
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    });
    console.log("sheets_sync_completed", {
      durationMs: Date.now() - startedAt,
      ...result
    });
    return result;
  } catch (error) {
    console.error("sheets_sync_failed", {
      phase,
      durationMs: Date.now() - startedAt,
      name: error instanceof Error ? error.name : "UnknownError",
      message: error instanceof Error ? error.message : "Unknown error"
    });
    throw error;
  }
};
