import type { AuthUser } from "@cntxt/shared";
import { ApplicationError } from "../errors";
import type { PublishedTeamResult } from "../../domain/team-evaluation/model";
import type { AcademicGroupQueryPort } from "../ports/academic-data";
import type { SiteAuthorizationPort } from "../ports/site-authorization";
import type { TeamEvaluationRepository } from "../ports/team-evaluation-repository";
import { validateEvaluation, validateSubmission, validateTeamSelection } from "../../domain/team-evaluation/policy";
import type { EvaluationInput, TeamSubmissionInput } from "../../domain/team-evaluation/model";

export interface TeamEvaluationActor {
  id: string;
  email: string;
  name?: string;
}

const userFor = (actor: TeamEvaluationActor): AuthUser => ({
  subject: actor.id,
  email: actor.email,
  ...(actor.name === undefined ? {} : { name: actor.name })
});

export class TeamEvaluationService {
  constructor(
    private readonly repository: TeamEvaluationRepository,
    private readonly groups: AcademicGroupQueryPort,
    private readonly authorization: SiteAuthorizationPort,
    private readonly enrollmentPeriod: string
  ) {}

  async studentTeamOptions(actorId: string) {
    await this.requireAnyPermission(actorId, ["team.choose", "team.submit"]);
    return this.repository.studentTeamOptions(actorId);
  }

  async selectStudentTeam(actorId: string, projectId: string, teamNumber: number): Promise<void> {
    await this.requirePermission(actorId, "team.choose");
    const issue = validateTeamSelection(projectId, teamNumber);
    if (issue) throw new ApplicationError(issue.code, issue.message);
    return this.repository.selectStudentTeam(actorId, projectId, teamNumber);
  }

  async studentSubmissions(actorId: string) {
    await this.requirePermission(actorId, "team.submit");
    return this.repository.studentTeamSubmission(actorId);
  }

  async saveStudentSubmission(actorId: string, projectId: string, input: TeamSubmissionInput) {
    await this.requirePermission(actorId, "team.submit");
    const issue = validateSubmission(input);
    if (issue) throw new ApplicationError(issue.code, issue.message);
    return this.repository.saveStudentTeamSubmission(actorId, projectId, input);
  }

  async teacherTeamSubmissions(actor: TeamEvaluationActor, groupId: string) {
    await this.requirePermission(actor.id, "project.evaluate");
    await this.requireAssignedGroup(actor, groupId);
    return this.repository.teacherTeamSubmissions(groupId);
  }

  async saveTeacherEvaluation(
    actor: TeamEvaluationActor,
    groupId: string,
    projectId: string,
    teamNumber: number,
    input: EvaluationInput
  ) {
    await this.requirePermission(actor.id, "project.evaluate");
    await this.requireAssignedGroup(actor, groupId);
    const selectionIssue = validateTeamSelection(projectId, teamNumber);
    if (selectionIssue) throw new ApplicationError(selectionIssue.code, selectionIssue.message);
    const issue = validateEvaluation(input);
    if (issue) throw new ApplicationError(issue.code, issue.message);
    return this.repository.saveTeacherTeamEvaluation(actor.id, groupId, projectId, teamNumber, input);
  }

  async guestProjectSummaries(actorId: string) {
    await this.requirePermission(actorId, "guest.summary");
    return this.repository.guestProjectSummaries(actorId);
  }

  async results(actor: TeamEvaluationActor): Promise<PublishedTeamResult[]> {
    if (await this.authorization.hasPermission(actor.id, "results.view_all")) {
      return this.repository.publishedTeamResults();
    }
    if (await this.authorization.hasPermission(actor.id, "results.view_assigned")) {
      const groups = await this.groups.groupsForUser(userFor(actor), this.enrollmentPeriod);
      return this.repository.publishedTeamResults(groups.map((group) => group.idGrupo));
    }
    if (await this.authorization.hasPermission(actor.id, "results.view_own")) {
      return (await this.repository.studentTeamSubmission(actor.id)).filter(
        (item): item is PublishedTeamResult => item.evaluation !== null
      );
    }
    throw new ApplicationError("PERMISSION_REQUIRED", "No tienes permiso para consultar resultados.");
  }

  private async requireAssignedGroup(actor: TeamEvaluationActor, groupId: string): Promise<void> {
    if (await this.authorization.isAdministrator(actor.id)) return;
    await this.groups.assertGroupAssigned(groupId, userFor(actor), this.enrollmentPeriod);
  }

  private async requirePermission(
    actorId: string,
    permission: "team.choose" | "team.submit" | "project.evaluate" | "guest.summary"
  ): Promise<void> {
    if (!(await this.authorization.hasPermission(actorId, permission))) {
      throw new ApplicationError("PERMISSION_REQUIRED", "No tienes permiso para realizar esta acción.");
    }
  }

  private async requireAnyPermission(
    actorId: string,
    permissions: readonly ("team.choose" | "team.submit")[]
  ): Promise<void> {
    for (const permission of permissions) {
      if (await this.authorization.hasPermission(actorId, permission)) return;
    }
    throw new ApplicationError("PERMISSION_REQUIRED", "No tienes permiso para realizar esta acción.");
  }
}
