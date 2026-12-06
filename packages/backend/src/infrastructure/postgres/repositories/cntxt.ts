import type { Catalogos, CursoIntegracion, Curriculo, Estudiante, Grupo, AuthUser } from "@cntxt/shared";
import { curriculumIraKey } from "@cntxt/shared";
import type { BackendEnv } from "../../../env";
import { withClient } from "../../../db/postgres";
import {
  catalogsWithClient,
  groupForUserWithClient,
  groupSelect,
  teacherIdsForUserWithClient,
  toGroup,
  type GroupRow
} from "./project-repository-helpers";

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
}
