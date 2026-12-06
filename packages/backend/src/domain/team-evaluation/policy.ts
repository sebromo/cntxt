import type { EvaluationInput, TeamSubmissionInput } from "./model";

export interface TeamPolicyIssue {
  code: string;
  message: string;
}

export const validateTeamSelection = (projectId: string, teamNumber: number): TeamPolicyIssue | null => {
  if (!projectId || !Number.isInteger(teamNumber) || teamNumber < 1 || teamNumber > 999) {
    return { code: "INVALID_TEAM_SELECTION", message: "Selecciona un equipo disponible." };
  }
  return null;
};

export const validateSubmission = (input: TeamSubmissionInput): TeamPolicyIssue | null => {
  if (input.title.length > 150 || input.summary.length > 3000 || input.conclusions.length > 2000) {
    return { code: "SUBMISSION_TOO_LONG", message: "La entrega supera el máximo de caracteres permitido." };
  }
  return null;
};

export const validateEvaluation = (input: EvaluationInput): TeamPolicyIssue | null => {
  const scores = [input.alignmentScore, input.contextScore, input.feasibilityScore, input.evidenceScore];
  if (
    scores.some((score) => score !== null && (!Number.isInteger(score) || score < 0 || score > 5)) ||
    input.observations.length > 3000
  ) {
    return { code: "INVALID_EVALUATION", message: "La evaluación debe usar puntajes enteros de 0 a 5." };
  }
  if (input.publish && scores.some((score) => score === null)) {
    return { code: "INCOMPLETE_EVALUATION", message: "Completa los cuatro criterios antes de publicar." };
  }
  return null;
};

export const totalScore = (scores: Array<number | null>): number | null =>
  scores.every((score): score is number => score !== null)
    ? Number((scores.reduce<number>((total, score) => total + score, 0) / scores.length).toFixed(2))
    : null;
