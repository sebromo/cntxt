export interface TeamSubmissionInput {
  title: string;
  summary: string;
  conclusions: string;
}

export interface EvaluationInput {
  alignmentScore: number | null;
  contextScore: number | null;
  feasibilityScore: number | null;
  evidenceScore: number | null;
  observations: string;
  publish: boolean;
}

export interface StudentTeamOption {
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
}

export interface PublishedEvaluation {
  alignmentScore: number;
  contextScore: number;
  feasibilityScore: number;
  evidenceScore: number;
  observations: string;
  total: number;
  publishedAt: string;
}

export interface StudentTeamSubmission {
  projectId: string;
  projectTitle: string;
  groupId: string;
  course: string;
  groupNumber: string;
  teamNumber: number;
  teamTitle: string;
  submission: TeamSubmissionInput | null;
  evaluation: PublishedEvaluation | null;
}

export interface PublishedTeamResult extends Omit<StudentTeamSubmission, "evaluation"> {
  evaluation: PublishedEvaluation;
}

export interface TeacherTeamSubmission {
  projectId: string;
  projectTitle: string;
  teamNumber: number;
  teamTitle: string;
  memberCount: number;
  submission: TeamSubmissionInput | null;
  evaluation: (EvaluationInput & { total: number | null; publishedAt: string | null }) | null;
}

export interface GuestProjectSummary {
  projectId: string;
  title: string;
  summary: string;
  teams: string[];
}
