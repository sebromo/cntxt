import type { AuthUser, Estudiante, Grupo } from "@cntxt/shared";
import type { AcademicGroupQueryPort } from "../../../application/ports/academic-data";
import type { BackendEnv } from "../../../env";
import { withClient } from "../../../db/postgres";
import {
  groupForUserWithClient,
  groupSelect,
  teacherIdsForUserWithClient,
  toGroup,
  type GroupRow
} from "./project-repository-helpers";

export class PostgresAcademicGroupRepository implements AcademicGroupQueryPort {
  constructor(private readonly env: BackendEnv) {}

  async groupsForUser(user: AuthUser, period: string): Promise<Grupo[]> {
    return withClient(this.env, async (client) => {
      const teacherIds = await teacherIdsForUserWithClient(client, user, period);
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
        [period, [...teacherIds]]
      );
      return result.rows.map(toGroup);
    });
  }

  async studentsForGroup(groupId: string, user: AuthUser, period: string): Promise<Estudiante[]> {
    return withClient(this.env, async (client) => {
      await groupForUserWithClient(client, groupId, user, period);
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
        [period, groupId]
      );
      return result.rows.map((row) => ({
        identificacion: row.student_id,
        nombres: row.student_first_name,
        apellidos: row.student_last_name
      }));
    });
  }

  async assertGroupAssigned(groupId: string, user: AuthUser, period: string): Promise<void> {
    await withClient(this.env, async (client) => {
      await groupForUserWithClient(client, groupId, user, period);
    });
  }
}
