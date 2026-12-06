import type {
  CatalogItem,
  Catalogos,
  CursoIntegracion,
  Curriculo,
  Estudiante,
  Grupo,
  AuthUser,
  ProyectoAula,
  ProyectoBorrador,
  ProyectoBorradorResumen,
  ProyectoPayload
} from "@cntxt/shared";
import { curriculumIraKey } from "@cntxt/shared";
import { validateProjectPayload } from "../../../domain/projects/project-policy";
import { ApplicationError } from "../../../application/errors";
import type { Client, QueryResultRow } from "pg";
import type { BackendEnv } from "../../../env";
import { withClient } from "../../../db/postgres";

type GroupRow = QueryResultRow & {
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

type CatalogCategory =
  "product_evidence" | "performance_evidence" | "sample_modality" | "research_line" | "agenda" | "project_context";

const CATEGORY_TO_API_KEY: Record<CatalogCategory, keyof Catalogos> = {
  product_evidence: "EvidenciasProducto",
  performance_evidence: "EvidenciasDesempeno",
  sample_modality: "ModalidadesMuestra",
  research_line: "LineasInvestigacion",
  agenda: "AgendaCTEIEx",
  project_context: "ContextoProyectos"
};

const categoryForApiKey: Record<keyof Catalogos, CatalogCategory> = {
  EvidenciasProducto: "product_evidence",
  EvidenciasDesempeno: "performance_evidence",
  ModalidadesMuestra: "sample_modality",
  LineasInvestigacion: "research_line",
  AgendaCTEIEx: "agenda",
  ContextoProyectos: "project_context"
};

const text = (value: unknown): string => String(value ?? "").trim();

const toGroup = (row: GroupRow): Grupo => ({
  idGrupo: row.id_grupo,
  codigoCurso: row.codigo_curso,
  nombreCurso: row.nombre_curso,
  numeroGrupo: row.numero_grupo,
  idDocente: row.id_docente ?? "",
  nombreDocente: row.nombre_docente,
  apellidoDocente: row.apellido_docente,
  emailDocenteInstitucional: row.email_docente_institucional
});

const groupSelect = `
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

const catalogsWithClient = async (client: Client): Promise<Catalogos> => {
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

const groupForUserWithClient = async (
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

const teacherIdsForUserWithClient = async (client: Client, user: AuthUser, period: string): Promise<Set<string>> => {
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

const bulkInsert = async (client: Client, table: string, columns: string[], rows: unknown[][]): Promise<void> => {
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

export class CntxtRepository {
  constructor(private readonly env: BackendEnv) {}

  async ping(): Promise<void> {
    await withClient(this.env, async (client) => {
      await client.query("SELECT 1");
    });
  }

  async catalogs(): Promise<Catalogos> {
    return withClient(this.env, catalogsWithClient);
  }

  async groupsForUser(user: AuthUser): Promise<Grupo[]> {
    return withClient(this.env, async (client) => {
      const teacherIds = await teacherIdsForUserWithClient(client, user, this.env.PERIODO_MATRICULAS);
      if (teacherIds.size === 0) return [];
      const result = await client.query<GroupRow>(
        `
        ${groupSelect}
        WHERE g.period_id = $1 AND g.active
          AND COALESCE(go_teacher.override_value, g.teacher_id) = ANY($2::text[])
        ORDER BY g.course_code,
          CASE WHEN g.group_number ~ '^[0-9]+$' THEN g.group_number::numeric END NULLS LAST,
          g.group_number
      `,
        [this.env.PERIODO_MATRICULAS, [...teacherIds]]
      );
      return result.rows.map(toGroup);
    });
  }

  async studentsForGroup(idGrupo: string, user: AuthUser): Promise<Estudiante[]> {
    return withClient(this.env, async (client) => {
      await groupForUserWithClient(client, idGrupo, user, this.env.PERIODO_MATRICULAS);
      const result = await client.query<{
        student_id: string;
        student_first_name: string;
        student_last_name: string;
      }>(
        `
        SELECT s.student_id,
          coalesce(first_override.override_value, s.student_first_name) AS student_first_name,
          coalesce(last_override.override_value, s.student_last_name) AS student_last_name
        FROM cntxt.enrollments e
        JOIN cntxt.students s ON s.student_id = e.student_id
        LEFT JOIN cntxt.academic_overrides first_override ON first_override.entity_type = 'student'
          AND first_override.entity_id = s.student_id AND first_override.field_name = 'first_name'
        LEFT JOIN cntxt.academic_overrides last_override ON last_override.entity_type = 'student'
          AND last_override.entity_id = s.student_id AND last_override.field_name = 'last_name'
        LEFT JOIN cntxt.academic_overrides status_override ON status_override.entity_type = 'enrollment'
          AND status_override.period_id = e.period_id AND status_override.entity_id = e.group_id
          AND status_override.related_id = e.student_id AND status_override.field_name = 'course_status'
        WHERE e.period_id = $1 AND e.group_id = $2
          AND coalesce(nullif(status_override.override_value, ''), nullif(e.course_status, ''),
            CASE WHEN e.active THEN 'matriculada' ELSE 'cancelada' END) = 'matriculada'
        ORDER BY last_override.override_value NULLS LAST, s.student_last_name,
          first_override.override_value NULLS LAST, s.student_first_name, s.student_id
      `,
        [this.env.PERIODO_MATRICULAS, idGrupo]
      );
      return result.rows.map((row) => ({
        identificacion: row.student_id,
        nombres: row.student_first_name,
        apellidos: row.student_last_name
      }));
    });
  }

  async curriculum(code: string): Promise<Curriculo | null> {
    return withClient(this.env, async (client) => {
      const curriculum = await client.query<{
        course_code: string;
        curriculum_name: string;
        learning_outcome: string;
      }>(
        `
        SELECT course_code, curriculum_name, learning_outcome
        FROM cntxt.curricula
        WHERE course_code = $1 AND active
      `,
        [code]
      );
      const row = curriculum.rows[0];
      if (!row) return null;
      const [uras, eras, iras] = await Promise.all([
        client.query<{ ura_id: string; description: string }>(
          `
          SELECT ura_id, description
          FROM cntxt.curriculum_uras
          WHERE course_code = $1 AND active
          ORDER BY ordinal
        `,
          [code]
        ),
        client.query<{ ura_id: string; era_id: string; description: string }>(
          `
          SELECT ura_id, era_id, description
          FROM cntxt.curriculum_eras
          WHERE course_code = $1 AND active
          ORDER BY ura_id, ordinal
        `,
          [code]
        ),
        client.query<{ ura_id: string; era_id: string; ira_id: string; ira_indicator: string }>(
          `
          SELECT ura_id, era_id, ira_id, ira_indicator
          FROM cntxt.curriculum_iras
          WHERE course_code = $1 AND active
          ORDER BY ura_id, era_id, ordinal
        `,
          [code]
        )
      ]);
      const curriculumUras = uras.rows.map((ura) => ({
        id: ura.ura_id,
        nombre: ura.description,
        eras: [] as Array<{
          id: string;
          nombre: string;
          iras: Array<{
            id: string;
            codigo: string;
            uraId: string;
            eraId: string;
            uraNombre: string;
            eraNombre: string;
            indicador: string;
          }>;
        }>
      }));
      const uraById = new Map(curriculumUras.map((ura) => [ura.id, ura]));
      for (const era of eras.rows) {
        uraById.get(era.ura_id)?.eras.push({
          id: era.era_id,
          nombre: era.description,
          iras: []
        });
      }
      const eraByKey = new Map(
        curriculumUras.flatMap((ura) =>
          ura.eras.map((era) => [JSON.stringify([ura.id, era.id]), { ura, era }] as const)
        )
      );
      for (const ira of iras.rows) {
        const parents = eraByKey.get(JSON.stringify([ira.ura_id, ira.era_id]));
        if (!parents) continue;
        parents.era.iras.push({
          id: curriculumIraKey(ira.ura_id, ira.era_id, ira.ira_id),
          codigo: ira.ira_id,
          uraId: ira.ura_id,
          eraId: ira.era_id,
          uraNombre: parents.ura.nombre,
          eraNombre: parents.era.nombre,
          indicador: ira.ira_indicator
        });
      }
      const flatIras = curriculumUras.flatMap((ura) => ura.eras.flatMap((era) => era.iras));
      return {
        codigoCurso: row.course_code,
        nombre: row.curriculum_name,
        unidadResultadoAprendizaje: row.learning_outcome,
        unidadesDidacticas: [],
        uras: curriculumUras,
        iras: flatIras
      };
    });
  }

  async searchCourses(criterion: string): Promise<CursoIntegracion[]> {
    const prefix = criterion.trim().toUpperCase();
    return withClient(this.env, async (client) => {
      const result = await client.query<{
        id_grupo: string;
        codigo_curso: string;
        nombre_curso: string;
        numero_grupo: string;
        nombre_docente: string;
        apellido_docente: string;
      }>(
        `
        SELECT
          g.group_id AS id_grupo,
          g.course_code AS codigo_curso,
          COALESCE(NULLIF(c.course_alias, ''), c.course_name, '') AS nombre_curso,
          g.group_number AS numero_grupo,
          t.teacher_first_name AS nombre_docente,
          t.teacher_last_name AS apellido_docente
        FROM cntxt.academic_groups g
        JOIN cntxt.courses c ON c.course_code = g.course_code
        JOIN cntxt.teachers t ON t.teacher_id = g.teacher_id
        WHERE g.period_id = $1 AND g.active
          AND (
            starts_with(upper(g.course_code), $2)
            OR starts_with(upper(COALESCE(NULLIF(c.course_alias, ''), c.course_name, '')), $2)
          )
        ORDER BY g.course_code,
          CASE WHEN g.group_number ~ '^[0-9]+$' THEN g.group_number::numeric END NULLS LAST,
          g.group_number
        LIMIT 100
      `,
        [this.env.PERIODO_MATRICULAS, prefix]
      );
      const seen = new Set<string>();
      return result.rows
        .filter((row) => {
          if (seen.has(row.id_grupo)) return false;
          seen.add(row.id_grupo);
          return true;
        })
        .map((row) => ({
          idGrupo: row.id_grupo,
          codigoCursoFuncional: row.codigo_curso,
          nombreCurso: row.nombre_curso,
          numeroGrupo: row.numero_grupo,
          nombreDocente: row.nombre_docente,
          apellidoDocente: row.apellido_docente
        }));
    });
  }

  async projectForGroup(idGrupo: string, user: AuthUser): Promise<ProyectoAula | null> {
    return withClient(this.env, async (client) => {
      await groupForUserWithClient(client, idGrupo, user, this.env.PERIODO_MATRICULAS);
      const result = await client.query<{
        project_id: string;
        period_id: string;
        group_id: string;
        course_code: string;
        group_number: string;
        teacher_id: string;
        teacher_first_name_snapshot: string;
        teacher_last_name_snapshot: string;
        teacher_email_institutional_snapshot: string;
        course_name_snapshot: string;
        program_snapshot: string | null;
        project_title: string;
        project_statement: string;
        status: string;
        data_authorized: boolean;
        created_at: Date;
        updated_at: Date;
        version: number;
        sample_modality_id: string;
        sample_modality_detail: string;
      }>(
        `
        SELECT p.*
        FROM cntxt.classroom_projects p
        WHERE p.period_id = $1 AND p.group_id = $2
      `,
        [this.env.PERIODO_OPERATIVO, idGrupo]
      );
      const row = result.rows[0];
      if (!row) return null;

      const [iras, catalogItems, teams, contexts, integrations, members] = await Promise.all([
        client.query<{ ira_id: string }>(
          "SELECT ira_id FROM cntxt.project_iras WHERE project_id = $1 ORDER BY ordinal",
          [row.project_id]
        ),
        client.query<{ category: CatalogCategory; item_id: string }>(
          "SELECT category, item_id FROM cntxt.project_catalog_items WHERE project_id = $1 ORDER BY category, ordinal",
          [row.project_id]
        ),
        client.query<{ team_number: number; team_title: string; project_type: "PA" | "PIA" }>(
          "SELECT team_number, team_title, project_type FROM cntxt.project_teams WHERE project_id = $1 ORDER BY team_number",
          [row.project_id]
        ),
        client.query<{ team_number: number; context_id: string }>(
          "SELECT team_number, context_id FROM cntxt.team_contexts WHERE project_id = $1 ORDER BY team_number, ordinal",
          [row.project_id]
        ),
        client.query<{
          team_number: number;
          integration_group_id: string;
          course_name_snapshot: string;
          teacher_first_name_snapshot: string;
          teacher_last_name_snapshot: string;
        }>(
          "SELECT team_number, integration_group_id, course_name_snapshot, teacher_first_name_snapshot, teacher_last_name_snapshot FROM cntxt.team_integrations WHERE project_id = $1 ORDER BY team_number, ordinal",
          [row.project_id]
        ),
        client.query<{ team_number: number; student_id: string }>(
          "SELECT team_number, student_id FROM cntxt.team_members WHERE project_id = $1 ORDER BY team_number, ordinal",
          [row.project_id]
        )
      ]);

      const selected = new Map<keyof Catalogos, string[]>();
      for (const item of catalogItems.rows) {
        const key = CATEGORY_TO_API_KEY[item.category];
        const values = selected.get(key) ?? [];
        values.push(item.item_id);
        selected.set(key, values);
      }
      const teamContexts = new Map<number, string[]>();
      for (const context of contexts.rows) {
        const values = teamContexts.get(context.team_number) ?? [];
        values.push(context.context_id);
        teamContexts.set(context.team_number, values);
      }
      const teamIntegrations = new Map<number, ProyectoAula["listaProyectos"][number]["integraciones"]>();
      for (const integration of integrations.rows) {
        const values = teamIntegrations.get(integration.team_number) ?? [];
        values.push({
          idGrupo: integration.integration_group_id,
          nombreCurso: integration.course_name_snapshot,
          nombreDocente: integration.teacher_first_name_snapshot,
          apellidoDocente: integration.teacher_last_name_snapshot
        });
        teamIntegrations.set(integration.team_number, values);
      }
      const teamStudents = new Map<number, ProyectoAula["listaProyectos"][number]["estudiantes"]>();
      for (const member of members.rows) {
        const values = teamStudents.get(member.team_number) ?? [];
        values.push({ identificacion: member.student_id, equipoNumero: member.team_number });
        teamStudents.set(member.team_number, values);
      }

      return {
        idProyectoAula: row.project_id,
        periodo: row.period_id,
        idGrupo: row.group_id,
        codigoCurso: row.course_code,
        numeroGrupo: row.group_number,
        idDocente: row.teacher_id,
        nombreDocente: row.teacher_first_name_snapshot,
        apellidoDocente: row.teacher_last_name_snapshot,
        emailDocenteInstitucional: row.teacher_email_institutional_snapshot,
        programa: row.program_snapshot ?? "",
        titulo: row.project_title,
        enunciado: row.project_statement,
        estado: row.status,
        fechaCreacion: row.created_at.toISOString(),
        fechaActualizacion: row.updated_at.toISOString(),
        autorizacionDatos: row.data_authorized,
        listaIras: iras.rows.map((ira) => ira.ira_id),
        listaEvidenciasProducto: selected.get("EvidenciasProducto") ?? [],
        listaEvidenciasDesempeno: selected.get("EvidenciasDesempeno") ?? [],
        ModalidadMuestra: row.sample_modality_id,
        detalleModalidadMuestra: row.sample_modality_detail,
        listaLineasInvest: selected.get("LineasInvestigacion") ?? [],
        listaAgendaCteiEx: selected.get("AgendaCTEIEx") ?? [],
        listaProyectos: teams.rows.map((team) => ({
          numeroProyecto: team.team_number,
          titulo: team.team_title,
          contexto: teamContexts.get(team.team_number) ?? [],
          esPia: team.project_type === "PIA",
          integraciones: teamIntegrations.get(team.team_number) ?? [],
          estudiantes: teamStudents.get(team.team_number) ?? []
        })),
        version: row.version
      };
    });
  }

  async projectDraftsForUser(user: AuthUser): Promise<ProyectoBorradorResumen[]> {
    return withClient(this.env, async (client) => {
      const teacherIds = await teacherIdsForUserWithClient(client, user, this.env.PERIODO_OPERATIVO);
      if (teacherIds.size === 0) return [];
      const result = await client.query<{
        id_grupo: string;
        titulo: string;
        updated_at: Date;
      }>(
        `
        SELECT d.group_id AS id_grupo, COALESCE(d.payload->>'titulo', '') AS titulo, d.updated_at
        FROM cntxt.project_drafts d
        JOIN cntxt.academic_groups g
          ON g.period_id = d.enrollment_period_id
          AND g.group_id = d.group_id
          AND g.course_code = d.course_code
          AND g.teacher_id = d.teacher_id
          AND g.group_number = d.group_number
        LEFT JOIN cntxt.academic_overrides teacher_override ON teacher_override.entity_type = 'group'
          AND teacher_override.period_id = g.period_id AND teacher_override.entity_id = g.group_id
          AND teacher_override.field_name = 'teacher_id'
        LEFT JOIN cntxt.teachers t ON t.teacher_id = g.teacher_id
        WHERE d.period_id = $1
          AND g.period_id = $2
          AND g.active
          AND COALESCE(teacher_override.override_value, g.teacher_id) = ANY($3::text[])
        ORDER BY d.updated_at DESC, d.group_id
      `,
        [this.env.PERIODO_OPERATIVO, this.env.PERIODO_MATRICULAS, [...teacherIds]]
      );
      return result.rows.map((row) => ({
        idGrupo: row.id_grupo,
        titulo: row.titulo,
        fechaActualizacion: row.updated_at.toISOString()
      }));
    });
  }

  async projectDraftForGroup(idGrupo: string, user: AuthUser): Promise<ProyectoBorrador | null> {
    return withClient(this.env, async (client) => {
      const group = await groupForUserWithClient(client, idGrupo, user, this.env.PERIODO_MATRICULAS);
      const result = await client.query<{
        version: number;
        updated_at: Date;
        payload: ProyectoPayload;
      }>(
        `
        SELECT version, updated_at, payload
        FROM cntxt.project_drafts
        WHERE period_id = $1 AND enrollment_period_id = $2 AND group_id = $3
          AND course_code = $4 AND teacher_id = $5 AND group_number = $6
      `,
        [
          this.env.PERIODO_OPERATIVO,
          this.env.PERIODO_MATRICULAS,
          idGrupo,
          group.codigo_curso,
          group.teacher_id_source,
          group.numero_grupo
        ]
      );
      const row = result.rows[0];
      if (!row) return null;
      return {
        estado: "Borrador",
        version: row.version,
        fechaActualizacion: row.updated_at.toISOString(),
        payload: row.payload
      };
    });
  }

  async saveDraft(payload: ProyectoPayload, user: AuthUser, expectedDraftVersion?: number): Promise<ProyectoBorrador> {
    return withClient(this.env, async (client) => {
      await client.query("BEGIN");
      try {
        const group = await groupForUserWithClient(client, payload.idGrupo, user, this.env.PERIODO_MATRICULAS, true);
        if (!group.teacher_id_source) {
          throw new ApplicationError(
            "TEACHER_ASSIGNMENT_INCOMPLETE",
            "El docente asignado aún no tiene identificación en la matrícula."
          );
        }
        const projectId = `${this.env.PERIODO_OPERATIVO}-${group.teacher_id_source}-${group.codigo_curso}-${group.numero_grupo}`;
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [projectId]);
        const currentResult = await client.query<{ version: number }>(
          "SELECT version FROM cntxt.project_drafts WHERE project_id = $1 FOR UPDATE",
          [projectId]
        );
        const current = currentResult.rows[0];
        if ((current && expectedDraftVersion !== current.version) || (!current && expectedDraftVersion !== undefined)) {
          throw new ApplicationError(
            "DRAFT_CONFLICT",
            "El borrador cambió desde que fue cargado. Recarga el grupo antes de guardar."
          );
        }

        await client.query(
          "INSERT INTO cntxt.periods (period_id) VALUES ($1) ON CONFLICT (period_id) DO UPDATE SET active = true",
          [this.env.PERIODO_OPERATIVO]
        );
        const saved = current
          ? await client.query<{ version: number; updated_at: Date }>(
              `
              UPDATE cntxt.project_drafts
              SET payload = $2::jsonb, status = 'Borrador', updated_at = now(), version = version + 1
              WHERE project_id = $1 AND version = $3
              RETURNING version, updated_at
            `,
              [projectId, JSON.stringify(payload), current.version]
            )
          : await client.query<{ version: number; updated_at: Date }>(
              `
              INSERT INTO cntxt.project_drafts (
                project_id, period_id, enrollment_period_id, group_id, course_code, teacher_id, group_number, payload
              ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)
              RETURNING version, updated_at
            `,
              [
                projectId,
                this.env.PERIODO_OPERATIVO,
                this.env.PERIODO_MATRICULAS,
                payload.idGrupo,
                group.codigo_curso,
                group.teacher_id_source,
                group.numero_grupo,
                JSON.stringify(payload)
              ]
            );
        const row = saved.rows[0];
        if (!row) throw new Error("Could not save project draft.");
        await client.query("COMMIT");
        return {
          estado: "Borrador",
          version: row.version,
          fechaActualizacion: row.updated_at.toISOString(),
          payload
        };
      } catch (error) {
        await client.query("ROLLBACK");
        if (error instanceof ApplicationError) throw error;
        const databaseError = error as { code?: string };
        if (databaseError.code === "23503" || databaseError.code === "23514") {
          throw new ApplicationError(
            "DRAFT_INTEGRITY_ERROR",
            "El borrador ya no corresponde con los registros académicos vigentes."
          );
        }
        if (databaseError.code === "23505") {
          throw new ApplicationError(
            "DRAFT_CONFLICT",
            "Ya existe un borrador para este grupo. Recarga antes de guardar."
          );
        }
        throw error;
      }
    });
  }

  async saveProject(
    payload: ProyectoPayload,
    user: AuthUser
  ): Promise<{ id: string; updated: boolean; version: number }> {
    return withClient(this.env, async (client) => {
      await client.query("BEGIN");
      try {
        const group = await groupForUserWithClient(client, payload.idGrupo, user, this.env.PERIODO_MATRICULAS, true);
        if (!group.teacher_id_source) {
          throw new ApplicationError(
            "TEACHER_ASSIGNMENT_INCOMPLETE",
            "El docente asignado aún no tiene identificación en la matrícula."
          );
        }
        const projectId = `${this.env.PERIODO_OPERATIVO}-${group.teacher_id_source}-${group.codigo_curso}-${group.numero_grupo}`;
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [projectId]);

        const [catalogs, students, existing] = await Promise.all([
          catalogsWithClient(client),
          client.query<{ student_id: string }>(
            `
            SELECT e.student_id FROM cntxt.enrollments e
            LEFT JOIN cntxt.academic_overrides status_override ON status_override.entity_type = 'enrollment'
              AND status_override.period_id = e.period_id AND status_override.entity_id = e.group_id
              AND status_override.related_id = e.student_id AND status_override.field_name = 'course_status'
            WHERE e.period_id = $1 AND e.group_id = $2
              AND coalesce(nullif(status_override.override_value, ''), nullif(e.course_status, ''),
                CASE WHEN e.active THEN 'matriculada' ELSE 'cancelada' END) = 'matriculada'
          `,
            [this.env.PERIODO_MATRICULAS, payload.idGrupo]
          ),
          client.query<{ version: number }>(
            "SELECT version FROM cntxt.classroom_projects WHERE project_id = $1 FOR UPDATE",
            [projectId]
          )
        ]);
        const enrolledIds = new Set(students.rows.map((student) => student.student_id));
        validateProjectPayload(payload, catalogs, enrolledIds);

        const integrationIds = [
          ...new Set(
            payload.listaProyectos.flatMap((team) =>
              team.esPia ? team.integraciones.map((integration) => integration.idGrupo) : []
            )
          )
        ];
        let integrationRows: Array<{
          group_id: string;
          course_name: string;
          teacher_first_name: string;
          teacher_last_name: string;
        }> = [];
        if (integrationIds.length) {
          const integrations = await client.query<{
            group_id: string;
            course_name: string;
            teacher_first_name: string;
            teacher_last_name: string;
          }>(
            `
            SELECT g.group_id, COALESCE(NULLIF(c.course_alias, ''), c.course_name, '') AS course_name,
              t.teacher_first_name,
              t.teacher_last_name
            FROM cntxt.academic_groups g
            JOIN cntxt.courses c ON c.course_code = g.course_code
            JOIN cntxt.teachers t ON t.teacher_id = g.teacher_id
            WHERE g.period_id = $1 AND g.active AND g.group_id = ANY($2::text[])
          `,
            [this.env.PERIODO_MATRICULAS, integrationIds]
          );
          integrationRows = integrations.rows;
          if (integrationRows.length !== integrationIds.length) {
            throw new ApplicationError(
              "INVALID_INTEGRATION",
              "Una integración apunta a un grupo que no existe en el período vigente."
            );
          }
        }
        const integrationById = new Map(integrationRows.map((row) => [row.group_id, row]));
        const current = existing.rows[0];
        if (current && payload.expectedVersion !== current.version) {
          throw new ApplicationError(
            "PROJECT_CONFLICT",
            "El proyecto cambió desde que fue cargado. Recarga el grupo antes de guardar."
          );
        }
        if (!current && payload.expectedVersion !== undefined) {
          throw new ApplicationError(
            "PROJECT_CONFLICT",
            "El proyecto ya no existe. Recarga el grupo antes de guardar."
          );
        }

        let version: number;
        const updated = Boolean(current);
        await client.query(
          "INSERT INTO cntxt.periods (period_id) VALUES ($1) ON CONFLICT (period_id) DO UPDATE SET active = true",
          [this.env.PERIODO_OPERATIVO]
        );
        if (current) {
          const update = await client.query<{ version: number }>(
            `
            UPDATE cntxt.classroom_projects SET
              teacher_first_name_snapshot = $2, teacher_last_name_snapshot = $3,
              teacher_email_institutional_snapshot = $4, course_name_snapshot = $5,
              project_title = $6, project_statement = $7, sample_modality_id = $8,
              sample_modality_detail = $9, data_authorized_at = now(),
              updated_at = now(), version = version + 1
            WHERE project_id = $1 AND version = $10
            RETURNING version
          `,
            [
              projectId,
              group.nombre_docente,
              group.apellido_docente,
              group.email_docente_institucional,
              group.nombre_curso,
              payload.titulo.trim(),
              payload.enunciado.trim(),
              payload.ModalidadMuestra,
              payload.detalleModalidadMuestra.trim(),
              current.version
            ]
          );
          if (!update.rows[0]) {
            throw new ApplicationError(
              "PROJECT_CONFLICT",
              "El proyecto cambió desde que fue cargado. Recarga el grupo antes de guardar."
            );
          }
          version = update.rows[0].version;
          await client.query("DELETE FROM cntxt.project_iras WHERE project_id = $1", [projectId]);
          await client.query("DELETE FROM cntxt.project_catalog_items WHERE project_id = $1", [projectId]);
          await client.query("DELETE FROM cntxt.project_teams WHERE project_id = $1", [projectId]);
        } else {
          const insert = await client.query<{ version: number }>(
            `
            INSERT INTO cntxt.classroom_projects (
              project_id, period_id, enrollment_period_id, group_id, course_code, teacher_id, group_number,
              teacher_first_name_snapshot, teacher_last_name_snapshot, teacher_email_institutional_snapshot,
              course_name_snapshot, data_authorized, data_authorized_at, project_title, project_statement,
              sample_modality_id, sample_modality_detail
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,true,now(),$12,$13,$14,$15)
            RETURNING version
          `,
            [
              projectId,
              this.env.PERIODO_OPERATIVO,
              this.env.PERIODO_MATRICULAS,
              payload.idGrupo,
              group.codigo_curso,
              group.teacher_id_source,
              group.numero_grupo,
              group.nombre_docente,
              group.apellido_docente,
              group.email_docente_institucional,
              group.nombre_curso,
              payload.titulo.trim(),
              payload.enunciado.trim(),
              payload.ModalidadMuestra,
              payload.detalleModalidadMuestra.trim()
            ]
          );
          version = insert.rows[0]?.version ?? 1;
        }

        const curriculumIras = await client.query<{
          ira_id: string;
          ura_id: string;
          era_id: string;
          ira_indicator: string;
        }>(
          `
          SELECT ira_id, ura_id, era_id, ira_indicator
          FROM cntxt.curriculum_iras
          WHERE course_code = $1
        `,
          [group.codigo_curso]
        );
        const curriculumIraByKey = new Map(
          curriculumIras.rows.map((ira) => [curriculumIraKey(ira.ura_id, ira.era_id, ira.ira_id), ira])
        );
        const iraRows = payload.listaIras.map((selectedId, ordinal) => {
          const id = text(selectedId);
          const curriculumIra = curriculumIraByKey.get(id);
          return [
            projectId,
            group.codigo_curso,
            id,
            curriculumIra?.ira_id ?? null,
            curriculumIra?.ira_indicator ?? "",
            ordinal,
            curriculumIra?.ura_id ?? "",
            curriculumIra?.era_id ?? ""
          ];
        });
        await bulkInsert(
          client,
          "cntxt.project_iras",
          [
            "project_id",
            "course_code",
            "ira_id",
            "curriculum_ira_id",
            "ira_indicator_snapshot",
            "ordinal",
            "ura_id",
            "era_id"
          ],
          iraRows
        );

        const catalogRows: unknown[][] = [];
        for (const [apiKey, ids] of Object.entries({
          EvidenciasProducto: payload.listaEvidenciasProducto,
          EvidenciasDesempeno: payload.listaEvidenciasDesempeno,
          LineasInvestigacion: payload.listaLineasInvest,
          AgendaCTEIEx: payload.listaAgendaCteiEx
        }) as Array<[keyof Catalogos, string[]]>) {
          ids.forEach((itemId, ordinal) =>
            catalogRows.push([projectId, categoryForApiKey[apiKey], text(itemId), ordinal])
          );
        }
        catalogRows.push([projectId, "sample_modality", payload.ModalidadMuestra, 0]);
        await bulkInsert(
          client,
          "cntxt.project_catalog_items",
          ["project_id", "category", "item_id", "ordinal"],
          catalogRows
        );

        const teamRows = payload.listaProyectos.map((team) => [
          projectId,
          team.numeroProyecto,
          team.titulo.trim(),
          team.esPia ? "PIA" : "PA"
        ]);
        await bulkInsert(
          client,
          "cntxt.project_teams",
          ["project_id", "team_number", "team_title", "project_type"],
          teamRows
        );
        const contextRows = payload.listaProyectos.flatMap((team) =>
          team.contexto.map((contextId, ordinal) => [
            projectId,
            team.numeroProyecto,
            "project_context",
            text(contextId),
            ordinal
          ])
        );
        await bulkInsert(
          client,
          "cntxt.team_contexts",
          ["project_id", "team_number", "category", "context_id", "ordinal"],
          contextRows
        );
        const teamIntegrationRows = payload.listaProyectos.flatMap((team) =>
          team.esPia
            ? team.integraciones.map((integration, ordinal) => {
                const details = integrationById.get(integration.idGrupo);
                if (!details)
                  throw new ApplicationError("INVALID_INTEGRATION", "Una integración apunta a un grupo no válido.");
                return [
                  projectId,
                  team.numeroProyecto,
                  this.env.PERIODO_MATRICULAS,
                  integration.idGrupo,
                  ordinal,
                  details.course_name,
                  details.teacher_first_name,
                  details.teacher_last_name
                ];
              })
            : []
        );
        await bulkInsert(
          client,
          "cntxt.team_integrations",
          [
            "project_id",
            "team_number",
            "integration_period_id",
            "integration_group_id",
            "ordinal",
            "course_name_snapshot",
            "teacher_first_name_snapshot",
            "teacher_last_name_snapshot"
          ],
          teamIntegrationRows
        );
        const memberRows = payload.listaProyectos.flatMap((team) =>
          team.estudiantes.map((student, ordinal) => [
            projectId,
            this.env.PERIODO_MATRICULAS,
            payload.idGrupo,
            team.numeroProyecto,
            text(student.identificacion),
            ordinal
          ])
        );
        await bulkInsert(
          client,
          "cntxt.team_members",
          ["project_id", "period_id", "group_id", "team_number", "student_id", "ordinal"],
          memberRows
        );

        await client.query("DELETE FROM cntxt.project_drafts WHERE project_id = $1", [projectId]);
        await client.query("COMMIT");
        return { id: projectId, updated, version };
      } catch (error) {
        await client.query("ROLLBACK");
        if (error instanceof ApplicationError) throw error;
        const databaseError = error as { code?: string };
        if (databaseError.code === "23503" || databaseError.code === "23514") {
          throw new ApplicationError(
            "PROJECT_INTEGRITY_ERROR",
            "Los datos del proyecto ya no corresponden con los registros académicos vigentes."
          );
        }
        if (databaseError.code === "23505") {
          throw new ApplicationError("PROJECT_CONFLICT", "Ya existe un proyecto con la clave del grupo.");
        }
        throw error;
      }
    });
  }
}

export { catalogsWithClient };
