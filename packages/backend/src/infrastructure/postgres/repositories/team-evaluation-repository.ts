import type { BackendEnv } from "../../../env";
import { ApplicationError } from "../../../application/errors";
import type { TeamEvaluationRepository } from "../../../application/ports/team-evaluation-repository";
import type {
  EvaluationInput,
  GuestProjectSummary,
  PublishedTeamResult,
  StudentTeamOption,
  StudentTeamSubmission,
  TeamSubmissionInput,
  TeacherTeamSubmission
} from "../../../domain/team-evaluation/model";
import { totalScore } from "../../../domain/team-evaluation/policy";
import { withClient } from "../../../db/postgres";

const acquireTeamLock = async (client: import("pg").Client, projectId: string, teamNumber: number): Promise<void> => {
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1), $2)", [projectId, teamNumber]);
};

const matchingStudentCte = `
  WITH matching_students AS (
    SELECT DISTINCT student.student_id
    FROM cntxt."user" account
    JOIN cntxt.students student ON true
    LEFT JOIN cntxt.academic_overrides email_override
      ON email_override.entity_type = 'student'
      AND email_override.entity_id = student.student_id
      AND email_override.field_name = 'institutional_email'
    WHERE account.id = $1 AND account."emailVerified" = true
      AND btrim(account.email) <> ''
      AND lower(btrim(coalesce(email_override.override_value, student.student_email_institutional)))
        = lower(btrim(account.email))
  ),
  safe_students AS (
    SELECT student_id FROM matching_students
    WHERE (SELECT count(*) FROM matching_students) = 1
  )
`;

export const studentTeamOptions = async (
  env: BackendEnv,
  authUserId: string
): Promise<
  Array<{
    projectId: string;
    projectTitle: string;
    projectStatement: string;
    groupId: string;
    course: string;
    groupNumber: string;
    teamNumber: number;
    teamTitle: string;
    selectedTeamNumber: number | null;
    published: boolean;
  }>
> =>
  withClient(env, async (client) => {
    const result = await client.query<{
      project_id: string;
      project_title: string;
      project_statement: string;
      group_id: string;
      course: string;
      group_number: string;
      team_number: number;
      team_title: string;
      selected_team_number: number | null;
      published_at: Date | null;
    }>(
      `
      ${matchingStudentCte}
      SELECT project.project_id, project.project_title, project.project_statement,
        project.group_id, coalesce(course.course_name, project.course_code) AS course,
        academic_group.group_number, team.team_number, team.team_title,
        membership.team_number AS selected_team_number, evaluation.published_at
      FROM safe_students matched
      JOIN cntxt.enrollments enrollment ON enrollment.student_id = matched.student_id
      JOIN cntxt.classroom_projects project
        ON project.enrollment_period_id = enrollment.period_id
        AND project.group_id = enrollment.group_id
      JOIN cntxt.project_teams team ON team.project_id = project.project_id
      JOIN cntxt.academic_groups academic_group
        ON academic_group.period_id = enrollment.period_id
        AND academic_group.group_id = enrollment.group_id
        AND academic_group.active
      JOIN cntxt.periods period ON period.period_id = enrollment.period_id AND period.active
      LEFT JOIN cntxt.courses course ON course.course_code = project.course_code
      LEFT JOIN cntxt.project_team_memberships membership
        ON membership.project_id = project.project_id AND membership.student_id = matched.student_id
      LEFT JOIN cntxt.team_evaluations evaluation
        ON evaluation.project_id = team.project_id AND evaluation.team_number = team.team_number
      LEFT JOIN cntxt.academic_overrides status_override ON status_override.entity_type = 'enrollment'
        AND status_override.period_id = enrollment.period_id
        AND status_override.entity_id = enrollment.group_id
        AND status_override.related_id = enrollment.student_id
        AND status_override.field_name = 'course_status'
      WHERE enrollment.period_id = $2
        AND coalesce(nullif(status_override.override_value, ''), nullif(enrollment.course_status, ''),
          CASE WHEN enrollment.active THEN 'matriculada' ELSE 'cancelada' END) = 'matriculada'
      ORDER BY course.course_name, academic_group.group_number, project.project_title, team.team_number
    `,
      [authUserId, env.PERIODO_MATRICULAS]
    );
    return result.rows.map((row) => ({
      projectId: row.project_id,
      projectTitle: row.project_title,
      projectStatement: row.project_statement,
      groupId: row.group_id,
      course: row.course,
      groupNumber: row.group_number,
      teamNumber: row.team_number,
      teamTitle: row.team_title,
      selectedTeamNumber: row.selected_team_number,
      published: row.published_at !== null
    }));
  });

export const selectStudentTeam = async (
  env: BackendEnv,
  authUserId: string,
  projectId: string,
  teamNumber: number
): Promise<void> =>
  withClient(env, async (client) => {
    await client.query("BEGIN");
    try {
      const eligibility = await client.query<{ student_id: string }>(
        `
        ${matchingStudentCte}
        SELECT matched.student_id
        FROM safe_students matched
        JOIN cntxt.project_teams team ON team.project_id = $2 AND team.team_number = $3
        JOIN cntxt.classroom_projects project ON project.project_id = team.project_id
        JOIN cntxt.enrollments enrollment
          ON enrollment.period_id = project.enrollment_period_id
          AND enrollment.group_id = project.group_id
          AND enrollment.student_id = matched.student_id
        JOIN cntxt.academic_groups academic_group
          ON academic_group.period_id = enrollment.period_id
          AND academic_group.group_id = enrollment.group_id
          AND academic_group.active
        JOIN cntxt.periods period ON period.period_id = enrollment.period_id AND period.active
        LEFT JOIN cntxt.academic_overrides status_override ON status_override.entity_type = 'enrollment'
          AND status_override.period_id = enrollment.period_id
          AND status_override.entity_id = enrollment.group_id
          AND status_override.related_id = enrollment.student_id
          AND status_override.field_name = 'course_status'
        WHERE enrollment.period_id = $4
          AND coalesce(nullif(status_override.override_value, ''), nullif(enrollment.course_status, ''),
            CASE WHEN enrollment.active THEN 'matriculada' ELSE 'cancelada' END) = 'matriculada'
        FOR UPDATE OF enrollment
      `,
        [authUserId, projectId, teamNumber, env.PERIODO_MATRICULAS]
      );
      const studentId = eligibility.rows[0]?.student_id;
      if (!studentId) {
        throw new ApplicationError("TEAM_SELECTION_NOT_ALLOWED", "No puedes seleccionar un equipo para este proyecto.");
      }
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))", [projectId, studentId]);
      const current = await client.query<{ team_number: number }>(
        "SELECT team_number FROM cntxt.project_team_memberships WHERE project_id = $1 AND student_id = $2 FOR UPDATE",
        [projectId, studentId]
      );
      const currentTeamNumber = current.rows[0]?.team_number;
      if (currentTeamNumber === teamNumber) {
        await client.query("COMMIT");
        return;
      }
      const teamNumbers = [
        ...new Set([currentTeamNumber, teamNumber].filter((value): value is number => value !== undefined))
      ].sort((left, right) => left - right);
      for (const number of teamNumbers) await acquireTeamLock(client, projectId, number);
      const published = await client.query<{ team_number: number }>(
        `
        SELECT team_number FROM cntxt.team_evaluations
        WHERE project_id = $1 AND team_number = ANY($2::integer[]) AND published_at IS NOT NULL
      `,
        [projectId, teamNumbers]
      );
      if (published.rowCount) {
        throw new ApplicationError(
          "TEAM_SELECTION_CLOSED",
          "No se puede cambiar de equipo después de publicar una evaluación."
        );
      }
      await client.query(
        `
        INSERT INTO cntxt.project_team_memberships
          (project_id, team_number, student_id, selected_by)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (project_id, student_id) DO UPDATE
          SET team_number = EXCLUDED.team_number, selected_by = EXCLUDED.selected_by, selected_at = now()
      `,
        [projectId, teamNumber, studentId, authUserId]
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  });

export const studentTeamSubmission = async (
  env: BackendEnv,
  authUserId: string
): Promise<
  Array<{
    projectId: string;
    projectTitle: string;
    groupId: string;
    course: string;
    groupNumber: string;
    teamNumber: number;
    teamTitle: string;
    submission: TeamSubmissionInput | null;
    evaluation: {
      alignmentScore: number;
      contextScore: number;
      feasibilityScore: number;
      evidenceScore: number;
      observations: string;
      total: number;
      publishedAt: string;
    } | null;
  }>
> =>
  withClient(env, async (client) => {
    const result = await client.query<{
      project_id: string;
      project_title: string;
      group_id: string;
      course: string;
      group_number: string;
      team_number: number;
      team_title: string;
      submission_title: string | null;
      summary: string | null;
      conclusions: string | null;
      alignment_score: number | null;
      context_score: number | null;
      feasibility_score: number | null;
      evidence_score: number | null;
      observations: string | null;
      published_at: Date | null;
    }>(
      `
      ${matchingStudentCte}
      SELECT project.project_id, project.project_title, project.group_id,
        coalesce(course.course_name, project.course_code) AS course, academic_group.group_number,
        team.team_number, team.team_title,
        submission.title AS submission_title, submission.summary, submission.conclusions,
        evaluation.alignment_score, evaluation.context_score, evaluation.feasibility_score,
        evaluation.evidence_score, evaluation.observations, evaluation.published_at
      FROM safe_students matched
      JOIN cntxt.project_team_memberships membership ON membership.student_id = matched.student_id
      JOIN cntxt.project_teams team
        ON team.project_id = membership.project_id AND team.team_number = membership.team_number
      JOIN cntxt.classroom_projects project ON project.project_id = team.project_id
      JOIN cntxt.academic_groups academic_group
        ON academic_group.period_id = project.enrollment_period_id AND academic_group.group_id = project.group_id
        AND academic_group.active
      JOIN cntxt.periods period ON period.period_id = project.enrollment_period_id AND period.active
      JOIN cntxt.enrollments enrollment
        ON enrollment.period_id = project.enrollment_period_id
        AND enrollment.group_id = project.group_id
        AND enrollment.student_id = matched.student_id
      LEFT JOIN cntxt.academic_overrides status_override ON status_override.entity_type = 'enrollment'
        AND status_override.period_id = enrollment.period_id
        AND status_override.entity_id = enrollment.group_id
        AND status_override.related_id = enrollment.student_id
        AND status_override.field_name = 'course_status'
      LEFT JOIN cntxt.courses course ON course.course_code = project.course_code
      LEFT JOIN cntxt.team_submissions submission
        ON submission.project_id = team.project_id AND submission.team_number = team.team_number
      LEFT JOIN cntxt.team_evaluations evaluation
        ON evaluation.project_id = team.project_id AND evaluation.team_number = team.team_number
        AND evaluation.published_at IS NOT NULL
      WHERE coalesce(nullif(status_override.override_value, ''), nullif(enrollment.course_status, ''),
          CASE WHEN enrollment.active THEN 'matriculada' ELSE 'cancelada' END) = 'matriculada'
      ORDER BY project.project_title, team.team_number
    `,
      [authUserId]
    );
    return result.rows.map((row) => {
      const scores = [row.alignment_score, row.context_score, row.feasibility_score, row.evidence_score];
      const {
        alignment_score: alignmentScore,
        context_score: contextScore,
        feasibility_score: feasibilityScore,
        evidence_score: evidenceScore,
        published_at: publishedAt
      } = row;
      const publishedEvaluation =
        publishedAt === null ||
        alignmentScore === null ||
        contextScore === null ||
        feasibilityScore === null ||
        evidenceScore === null
          ? null
          : {
              alignmentScore,
              contextScore,
              feasibilityScore,
              evidenceScore,
              observations: row.observations ?? "",
              total: totalScore(scores) ?? 0,
              publishedAt: publishedAt.toISOString()
            };
      return {
        projectId: row.project_id,
        projectTitle: row.project_title,
        groupId: row.group_id,
        course: row.course,
        groupNumber: row.group_number,
        teamNumber: row.team_number,
        teamTitle: row.team_title,
        submission:
          row.submission_title === null
            ? null
            : { title: row.submission_title, summary: row.summary ?? "", conclusions: row.conclusions ?? "" },
        evaluation: publishedEvaluation
      };
    });
  });

export const publishedTeamResults = async (
  env: BackendEnv,
  groupIds?: string[]
): Promise<
  Array<{
    projectId: string;
    projectTitle: string;
    groupId: string;
    course: string;
    groupNumber: string;
    teamNumber: number;
    teamTitle: string;
    submission: TeamSubmissionInput | null;
    evaluation: {
      alignmentScore: number;
      contextScore: number;
      feasibilityScore: number;
      evidenceScore: number;
      observations: string;
      total: number;
      publishedAt: string;
    };
  }>
> =>
  withClient(env, async (client) => {
    const result = await client.query<{
      project_id: string;
      project_title: string;
      group_id: string;
      course: string;
      group_number: string;
      team_number: number;
      team_title: string;
      submission_title: string | null;
      summary: string | null;
      conclusions: string | null;
      alignment_score: number;
      context_score: number;
      feasibility_score: number;
      evidence_score: number;
      observations: string;
      published_at: Date;
    }>(
      `
        SELECT project.project_id, project.project_title, project.group_id,
          coalesce(course.course_name, project.course_code) AS course, academic_group.group_number,
          team.team_number, team.team_title,
          submission.title AS submission_title, submission.summary, submission.conclusions,
          evaluation.alignment_score, evaluation.context_score, evaluation.feasibility_score,
          evaluation.evidence_score, evaluation.observations, evaluation.published_at
        FROM cntxt.team_evaluations evaluation
        JOIN cntxt.project_teams team
          ON team.project_id = evaluation.project_id AND team.team_number = evaluation.team_number
        JOIN cntxt.classroom_projects project ON project.project_id = team.project_id
        JOIN cntxt.academic_groups academic_group
          ON academic_group.period_id = project.enrollment_period_id AND academic_group.group_id = project.group_id
        LEFT JOIN cntxt.courses course ON course.course_code = project.course_code
        LEFT JOIN cntxt.team_submissions submission
          ON submission.project_id = team.project_id AND submission.team_number = team.team_number
        WHERE evaluation.published_at IS NOT NULL AND project.enrollment_period_id = $1
          AND ($2::text[] IS NULL OR project.group_id = ANY($2::text[]))
        ORDER BY course.course_name, academic_group.group_number, project.project_title, team.team_number
      `,
      [env.PERIODO_OPERATIVO, groupIds ?? null]
    );
    return result.rows.map((row) => {
      const scores = [row.alignment_score, row.context_score, row.feasibility_score, row.evidence_score];
      return {
        projectId: row.project_id,
        projectTitle: row.project_title,
        groupId: row.group_id,
        course: row.course,
        groupNumber: row.group_number,
        teamNumber: row.team_number,
        teamTitle: row.team_title,
        submission:
          row.submission_title === null
            ? null
            : { title: row.submission_title, summary: row.summary ?? "", conclusions: row.conclusions ?? "" },
        evaluation: {
          alignmentScore: row.alignment_score,
          contextScore: row.context_score,
          feasibilityScore: row.feasibility_score,
          evidenceScore: row.evidence_score,
          observations: row.observations,
          total: totalScore(scores) ?? 0,
          publishedAt: row.published_at.toISOString()
        }
      };
    });
  });

export const saveStudentTeamSubmission = async (
  env: BackendEnv,
  authUserId: string,
  projectId: string,
  input: TeamSubmissionInput
): Promise<{ version: number; updatedAt: string }> =>
  withClient(env, async (client) => {
    await client.query("BEGIN");
    try {
      const membership = await client.query<{ team_number: number }>(
        `
        ${matchingStudentCte}
        SELECT membership.team_number
        FROM safe_students matched
        JOIN cntxt.project_team_memberships membership ON membership.student_id = matched.student_id
        JOIN cntxt.classroom_projects project ON project.project_id = membership.project_id
        JOIN cntxt.academic_groups academic_group
          ON academic_group.period_id = project.enrollment_period_id AND academic_group.group_id = project.group_id
          AND academic_group.active
        JOIN cntxt.periods period ON period.period_id = project.enrollment_period_id AND period.active
        JOIN cntxt.enrollments enrollment
          ON enrollment.period_id = project.enrollment_period_id
          AND enrollment.group_id = project.group_id
          AND enrollment.student_id = matched.student_id
        LEFT JOIN cntxt.academic_overrides status_override ON status_override.entity_type = 'enrollment'
          AND status_override.period_id = enrollment.period_id
          AND status_override.entity_id = enrollment.group_id
          AND status_override.related_id = enrollment.student_id
          AND status_override.field_name = 'course_status'
        WHERE membership.project_id = $2
          AND coalesce(nullif(status_override.override_value, ''), nullif(enrollment.course_status, ''),
            CASE WHEN enrollment.active THEN 'matriculada' ELSE 'cancelada' END) = 'matriculada'
        FOR UPDATE OF membership, enrollment
      `,
        [authUserId, projectId]
      );
      const teamNumber = membership.rows[0]?.team_number;
      if (teamNumber === undefined) {
        throw new ApplicationError(
          "TEAM_SELECTION_NOT_ALLOWED",
          "Se requiere matrícula activa y equipo seleccionado para entregar el trabajo."
        );
      }
      await acquireTeamLock(client, projectId, teamNumber);
      const evaluation = await client.query(
        "SELECT 1 FROM cntxt.team_evaluations WHERE project_id = $1 AND team_number = $2 AND published_at IS NOT NULL FOR UPDATE",
        [projectId, teamNumber]
      );
      if (evaluation.rowCount) {
        throw new ApplicationError("SUBMISSION_LOCKED", "La entrega quedó bloqueada al publicarse la evaluación.");
      }
      const result = await client.query<{ version: number; updated_at: Date }>(
        `
        INSERT INTO cntxt.team_submissions
          (project_id, team_number, title, summary, conclusions, updated_by)
        VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (project_id, team_number) DO UPDATE
          SET title = EXCLUDED.title, summary = EXCLUDED.summary, conclusions = EXCLUDED.conclusions,
            updated_by = EXCLUDED.updated_by, updated_at = now(),
            version = cntxt.team_submissions.version + 1
        RETURNING version, updated_at
      `,
        [projectId, teamNumber, input.title, input.summary, input.conclusions, authUserId]
      );
      const row = result.rows[0];
      await client.query("COMMIT");
      if (!row) throw new Error("Team submission save returned no row.");
      return { version: row.version, updatedAt: row.updated_at.toISOString() };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  });

export const teacherTeamSubmissions = async (
  env: BackendEnv,
  groupId: string
): Promise<
  Array<{
    projectId: string;
    projectTitle: string;
    teamNumber: number;
    teamTitle: string;
    memberCount: number;
    submission: TeamSubmissionInput | null;
    evaluation: (EvaluationInput & { total: number | null; publishedAt: string | null }) | null;
  }>
> =>
  withClient(env, async (client) => {
    const result = await client.query<{
      project_id: string;
      project_title: string;
      team_number: number;
      team_title: string;
      member_count: number;
      submission_title: string | null;
      summary: string | null;
      conclusions: string | null;
      alignment_score: number | null;
      context_score: number | null;
      feasibility_score: number | null;
      evidence_score: number | null;
      observations: string | null;
      published_at: Date | null;
    }>(
      `
      SELECT project.project_id, project.project_title, team.team_number, team.team_title,
        count(DISTINCT membership.student_id)::integer AS member_count,
        submission.title AS submission_title, submission.summary, submission.conclusions,
        evaluation.alignment_score, evaluation.context_score, evaluation.feasibility_score,
        evaluation.evidence_score, evaluation.observations, evaluation.published_at
      FROM cntxt.classroom_projects project
      JOIN cntxt.project_teams team ON team.project_id = project.project_id
      LEFT JOIN cntxt.project_team_memberships membership
        ON membership.project_id = team.project_id AND membership.team_number = team.team_number
      LEFT JOIN cntxt.team_submissions submission
        ON submission.project_id = team.project_id AND submission.team_number = team.team_number
      LEFT JOIN cntxt.team_evaluations evaluation
        ON evaluation.project_id = team.project_id AND evaluation.team_number = team.team_number
      WHERE project.enrollment_period_id = $1 AND project.group_id = $2
      GROUP BY project.project_id, project.project_title, team.team_number, team.team_title,
        submission.title, submission.summary, submission.conclusions, evaluation.alignment_score,
        evaluation.context_score, evaluation.feasibility_score, evaluation.evidence_score,
        evaluation.observations, evaluation.published_at
      ORDER BY project.project_title, team.team_number
    `,
      [env.PERIODO_OPERATIVO, groupId]
    );
    return result.rows.map((row) => {
      const scores = [row.alignment_score, row.context_score, row.feasibility_score, row.evidence_score];
      const hasEvaluation = scores.some((score) => score !== null) || row.published_at !== null;
      return {
        projectId: row.project_id,
        projectTitle: row.project_title,
        teamNumber: row.team_number,
        teamTitle: row.team_title,
        memberCount: row.member_count,
        submission:
          row.submission_title === null
            ? null
            : { title: row.submission_title, summary: row.summary ?? "", conclusions: row.conclusions ?? "" },
        evaluation: hasEvaluation
          ? {
              alignmentScore: row.alignment_score,
              contextScore: row.context_score,
              feasibilityScore: row.feasibility_score,
              evidenceScore: row.evidence_score,
              observations: row.observations ?? "",
              publish: row.published_at !== null,
              total: totalScore(scores),
              publishedAt: row.published_at?.toISOString() ?? null
            }
          : null
      };
    });
  });

export const saveTeacherTeamEvaluation = async (
  env: BackendEnv,
  actorUserId: string,
  groupId: string,
  projectId: string,
  teamNumber: number,
  input: EvaluationInput
): Promise<{ total: number | null; publishedAt: string | null }> =>
  withClient(env, async (client) => {
    const scores = [input.alignmentScore, input.contextScore, input.feasibilityScore, input.evidenceScore];
    await client.query("BEGIN");
    try {
      await acquireTeamLock(client, projectId, teamNumber);
      const team = await client.query(
        `
        SELECT 1 FROM cntxt.project_teams team
        JOIN cntxt.classroom_projects project ON project.project_id = team.project_id
        WHERE team.project_id = $1 AND team.team_number = $2
          AND project.group_id = $3 AND project.enrollment_period_id = $4
      `,
        [projectId, teamNumber, groupId, env.PERIODO_OPERATIVO]
      );
      if (!team.rowCount) throw new ApplicationError("TEAM_NOT_FOUND", "El equipo no pertenece al grupo.");
      const work = await client.query(
        "SELECT 1 FROM cntxt.team_submissions WHERE project_id = $1 AND team_number = $2",
        [projectId, teamNumber]
      );
      if (!work.rowCount) throw new ApplicationError("SUBMISSION_REQUIRED", "El equipo aún no ha guardado su entrega.");
      const existing = await client.query(
        "SELECT 1 FROM cntxt.team_evaluations WHERE project_id = $1 AND team_number = $2 AND published_at IS NOT NULL FOR UPDATE",
        [projectId, teamNumber]
      );
      if (existing.rowCount) {
        throw new ApplicationError("EVALUATION_ALREADY_PUBLISHED", "La evaluación publicada ya no se puede modificar.");
      }
      const saved = await client.query<{ published_at: Date | null }>(
        `
        INSERT INTO cntxt.team_evaluations
          (project_id, team_number, alignment_score, context_score, feasibility_score,
            evidence_score, observations, evaluated_by, updated_at, published_at, published_by)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now(),
          CASE WHEN $9 THEN now() ELSE NULL END, CASE WHEN $9 THEN $8 ELSE NULL END)
        ON CONFLICT (project_id, team_number) DO UPDATE
          SET alignment_score = EXCLUDED.alignment_score, context_score = EXCLUDED.context_score,
            feasibility_score = EXCLUDED.feasibility_score, evidence_score = EXCLUDED.evidence_score,
            observations = EXCLUDED.observations, evaluated_by = EXCLUDED.evaluated_by,
            updated_at = now(), published_at = EXCLUDED.published_at, published_by = EXCLUDED.published_by
        RETURNING published_at
      `,
        [
          projectId,
          teamNumber,
          input.alignmentScore,
          input.contextScore,
          input.feasibilityScore,
          input.evidenceScore,
          input.observations,
          actorUserId,
          input.publish
        ]
      );
      const publishedAt = saved.rows[0]?.published_at ?? null;
      await client.query("COMMIT");
      return { total: totalScore(scores), publishedAt: publishedAt?.toISOString() ?? null };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  });

export const guestProjectSummaries = async (
  env: BackendEnv,
  authUserId: string
): Promise<Array<{ projectId: string; title: string; summary: string; teams: string[] }>> =>
  withClient(env, async (client) => {
    const result = await client.query<{
      project_id: string;
      project_title: string;
      project_statement: string;
      team_titles: string[];
    }>(
      `
      SELECT project.project_id, project.project_title, project.project_statement,
        coalesce(array_agg(team.team_title ORDER BY team.team_number)
          FILTER (WHERE team.team_number IS NOT NULL), ARRAY[]::text[]) AS team_titles
      FROM cntxt.guest_project_access access
      JOIN cntxt.classroom_projects project ON project.project_id = access.project_id
      LEFT JOIN cntxt.project_teams team ON team.project_id = project.project_id
      WHERE access.auth_user_id = $1
      GROUP BY project.project_id, project.project_title, project.project_statement
      ORDER BY project.project_title
    `,
      [authUserId]
    );
    return result.rows.map((row) => ({
      projectId: row.project_id,
      title: row.project_title,
      summary: row.project_statement,
      teams: row.team_titles
    }));
  });

export class PostgresTeamEvaluationRepository implements TeamEvaluationRepository {
  constructor(private readonly env: BackendEnv) {}

  studentTeamOptions(authUserId: string): Promise<StudentTeamOption[]> {
    return studentTeamOptions(this.env, authUserId);
  }

  selectStudentTeam(authUserId: string, projectId: string, teamNumber: number): Promise<void> {
    return selectStudentTeam(this.env, authUserId, projectId, teamNumber);
  }

  studentTeamSubmission(authUserId: string): Promise<StudentTeamSubmission[]> {
    return studentTeamSubmission(this.env, authUserId);
  }

  publishedTeamResults(groupIds?: string[]): Promise<PublishedTeamResult[]> {
    return publishedTeamResults(this.env, groupIds);
  }

  saveStudentTeamSubmission(
    authUserId: string,
    projectId: string,
    input: TeamSubmissionInput
  ): Promise<{ version: number; updatedAt: string }> {
    return saveStudentTeamSubmission(this.env, authUserId, projectId, input);
  }

  teacherTeamSubmissions(groupId: string): Promise<TeacherTeamSubmission[]> {
    return teacherTeamSubmissions(this.env, groupId);
  }

  saveTeacherTeamEvaluation(
    actorUserId: string,
    groupId: string,
    projectId: string,
    teamNumber: number,
    input: EvaluationInput
  ): Promise<{ total: number | null; publishedAt: string | null }> {
    return saveTeacherTeamEvaluation(this.env, actorUserId, groupId, projectId, teamNumber, input);
  }

  guestProjectSummaries(authUserId: string): Promise<GuestProjectSummary[]> {
    return guestProjectSummaries(this.env, authUserId);
  }
}
