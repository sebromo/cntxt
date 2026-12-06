import type { AuthUser, CatalogItem, Catalogos, Grupo } from "@cntxt/shared";
import { ApplicationError } from "../../../application/errors";
import type { Client, QueryResultRow } from "pg";

export type GroupRow = QueryResultRow & {
  id_grupo: string;
  codigo_curso: string;
  nombre_curso: string;
  numero_grupo: string;
  id_docente: string | null;
  teacher_id_source: string | null;
  nombre_docente: string;
  apellido_docente: string;
  email_docente_institucional: string;
};

export type CatalogCategory =
  "product_evidence" | "performance_evidence" | "sample_modality" | "research_line" | "agenda" | "project_context";

export const CATEGORY_TO_API_KEY: Record<CatalogCategory, keyof Catalogos> = {
  product_evidence: "EvidenciasProducto",
  performance_evidence: "EvidenciasDesempeno",
  sample_modality: "ModalidadesMuestra",
  research_line: "LineasInvestigacion",
  agenda: "AgendaCTEIEx",
  project_context: "ContextoProyectos"
};

export const categoryForApiKey: Record<keyof Catalogos, CatalogCategory> = {
  EvidenciasProducto: "product_evidence",
  EvidenciasDesempeno: "performance_evidence",
  ModalidadesMuestra: "sample_modality",
  LineasInvestigacion: "research_line",
  AgendaCTEIEx: "agenda",
  ContextoProyectos: "project_context"
};

export const text = (value: unknown): string => String(value ?? "").trim();

export const toGroup = (row: GroupRow): Grupo => ({
  idGrupo: row.id_grupo,
  codigoCurso: row.codigo_curso,
  nombreCurso: row.nombre_curso,
  numeroGrupo: row.numero_grupo,
  idDocente: row.id_docente ?? "",
  nombreDocente: row.nombre_docente,
  apellidoDocente: row.apellido_docente,
  emailDocenteInstitucional: row.email_docente_institucional
});

export const groupSelect = `
  SELECT
    g.group_id AS id_grupo,
    g.course_code AS codigo_curso,
    COALESCE(NULLIF(course_alias_override.override_value, ''), NULLIF(c.course_alias, ''),
      course_name_override.override_value, c.course_name, '') AS nombre_curso,
    g.group_number AS numero_grupo,
    COALESCE(go_teacher.override_value, g.teacher_id) AS id_docente,
    g.teacher_id AS teacher_id_source,
    COALESCE(to_first.override_value, t.teacher_first_name, g.teacher_first_name_snapshot, '') AS nombre_docente,
    COALESCE(to_last.override_value, t.teacher_last_name, g.teacher_last_name_snapshot, '') AS apellido_docente,
    COALESCE(to_email.override_value, NULLIF(t.teacher_email_institutional, ''), g.teacher_email_institutional_snapshot, '') AS email_docente_institucional
  FROM cntxt.academic_groups g
  LEFT JOIN cntxt.academic_overrides go_teacher ON go_teacher.entity_type = 'group'
    AND go_teacher.period_id = g.period_id AND go_teacher.entity_id = g.group_id AND go_teacher.field_name = 'teacher_id'
  LEFT JOIN cntxt.teachers t ON t.teacher_id = COALESCE(go_teacher.override_value, g.teacher_id)
  LEFT JOIN cntxt.academic_overrides to_first ON to_first.entity_type = 'teacher'
    AND to_first.entity_id = t.teacher_id AND to_first.field_name = 'first_name'
  LEFT JOIN cntxt.academic_overrides to_last ON to_last.entity_type = 'teacher'
    AND to_last.entity_id = t.teacher_id AND to_last.field_name = 'last_name'
  LEFT JOIN cntxt.academic_overrides to_email ON to_email.entity_type = 'teacher'
    AND to_email.entity_id = t.teacher_id AND to_email.field_name = 'institutional_email'
  JOIN cntxt.courses c ON c.course_code = g.course_code
  LEFT JOIN cntxt.academic_overrides course_name_override ON course_name_override.entity_type = 'course'
    AND course_name_override.entity_id = c.course_code AND course_name_override.field_name = 'course_name'
  LEFT JOIN cntxt.academic_overrides course_alias_override ON course_alias_override.entity_type = 'course'
    AND course_alias_override.entity_id = c.course_code AND course_alias_override.field_name = 'course_alias'
`;

export const catalogsWithClient = async (client: Client): Promise<Catalogos> => {
  const result = await client.query<{
    category: CatalogCategory;
    item_id: string;
    catalog_item_name: string;
    group_inv: string;
  }>(`
    SELECT category, item_id, catalog_item_name, group_inv
    FROM cntxt.catalog_items
    WHERE active
    ORDER BY category, item_id
  `);
  const catalogs: Catalogos = {
    EvidenciasProducto: [],
    EvidenciasDesempeno: [],
    ModalidadesMuestra: [],
    LineasInvestigacion: [],
    AgendaCTEIEx: [],
    ContextoProyectos: []
  };
  for (const row of result.rows) {
    const item: CatalogItem = {
      id: row.item_id,
      nombre: row.catalog_item_name,
      ...(row.category === "research_line" && row.group_inv ? { grupoInv: row.group_inv } : {})
    };
    catalogs[CATEGORY_TO_API_KEY[row.category]].push(item);
  }
  return catalogs;
};

export const groupForUserWithClient = async (
  client: Client,
  idGrupo: string,
  user: AuthUser,
  period: string,
  lock = false
): Promise<GroupRow> => {
  const result = await client.query<GroupRow>(
    `
    ${groupSelect}
    WHERE g.period_id = $1 AND g.group_id = $2 AND g.active
    ${lock ? "FOR SHARE OF g" : ""}
  `,
    [period, idGrupo]
  );
  const group = result.rows[0];
  if (!group) {
    const exists = await client.query("SELECT 1 FROM cntxt.academic_groups WHERE period_id = $1 AND group_id = $2", [
      period,
      idGrupo
    ]);
    if (exists.rowCount) throw new ApplicationError("GROUP_FORBIDDEN", "El grupo no está asignado al usuario.");
    throw new ApplicationError("GROUP_NOT_FOUND", "El grupo no existe.");
  }
  const assigned = await teacherIdsForUserWithClient(client, user, period);
  if (!group.id_docente || !assigned.has(group.id_docente)) {
    throw new ApplicationError("GROUP_FORBIDDEN", "El grupo no está asignado al usuario.");
  }
  return group;
};

export const teacherIdsForUserWithClient = async (
  client: Client,
  user: AuthUser,
  period: string
): Promise<Set<string>> => {
  const result = await client.query<{ teacher_id: string }>(
    `
    WITH matching_teachers AS (
      SELECT teacher_id
      FROM cntxt.teachers
      WHERE active
        AND NULLIF(trim(teacher_email_institutional), '') IS NOT NULL
        AND lower(trim(teacher_email_institutional)) = lower(trim($1))
    )
    SELECT mt.teacher_id
    FROM matching_teachers mt
    WHERE (SELECT count(*) FROM matching_teachers) = 1
      AND EXISTS (
        SELECT 1
        FROM cntxt.academic_groups g
        LEFT JOIN cntxt.academic_overrides go_teacher ON go_teacher.entity_type = 'group'
          AND go_teacher.period_id = g.period_id
          AND go_teacher.entity_id = g.group_id
          AND go_teacher.field_name = 'teacher_id'
        WHERE COALESCE(go_teacher.override_value, g.teacher_id) = mt.teacher_id
          AND g.period_id = $2 AND g.active
      )
  `,
    [user.email, period]
  );
  return new Set(result.rows.map((row) => row.teacher_id));
};

export const bulkInsert = async (
  client: Client,
  table: string,
  columns: string[],
  rows: unknown[][]
): Promise<void> => {
  if (!rows.length) return;
  const values: unknown[] = [];
  const tuples = rows.map((row) => {
    const placeholders = row.map((value) => {
      values.push(value);
      return `$${values.length}`;
    });
    return `(${placeholders.join(", ")})`;
  });
  await client.query(`INSERT INTO ${table} (${columns.join(", ")}) VALUES ${tuples.join(", ")}`, values);
};
