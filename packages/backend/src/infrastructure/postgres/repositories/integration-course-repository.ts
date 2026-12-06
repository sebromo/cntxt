import type { CursoIntegracion } from "@cntxt/shared";
import type { IntegrationCourseQueryPort } from "../../../application/ports/academic-data";
import type { BackendEnv } from "../../../env";
import { withClient } from "../../../db/postgres";

export class PostgresIntegrationCourseRepository implements IntegrationCourseQueryPort {
  constructor(private readonly env: BackendEnv) {}

  async searchCourses(criterion: string, period: string): Promise<CursoIntegracion[]> {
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
        [period, prefix]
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
