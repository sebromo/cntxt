import type {
  EvaluationInput,
  GuestProjectSummary,
  PublishedTeamResult,
  StudentTeamOption,
  StudentTeamSubmission,
  TeamSubmissionInput,
  TeacherTeamSubmission
} from "../../domain/team-evaluation/model";

export interface TeamEvaluationRepository {
  studentTeamOptions(authUserId: string): Promise<StudentTeamOption[]>;
  selectStudentTeam(authUserId: string, projectId: string, teamNumber: number): Promise<void>;
  studentTeamSubmission(authUserId: string): Promise<StudentTeamSubmission[]>;
  publishedTeamResults(groupIds?: string[]): Promise<PublishedTeamResult[]>;
  saveStudentTeamSubmission(
    authUserId: string,
    projectId: string,
    input: TeamSubmissionInput
  ): Promise<{ version: number; updatedAt: string }>;
  teacherTeamSubmissions(groupId: string): Promise<TeacherTeamSubmission[]>;
  saveTeacherTeamEvaluation(
    actorUserId: string,
    groupId: string,
    projectId: string,
    teamNumber: number,
    input: EvaluationInput
  ): Promise<{ total: number | null; publishedAt: string | null }>;
  guestProjectSummaries(authUserId: string): Promise<GuestProjectSummary[]>;
}
