import { describe, expect, it, vi } from "vitest";
import type { Grupo } from "@cntxt/shared";
import { ApplicationError } from "../../src/application/errors";
import { TeamEvaluationService } from "../../src/application/team-evaluation/team-evaluation-service";
import type { AcademicGroupQueryPort } from "../../src/application/ports/academic-data";
import type { SiteAuthorizationPort } from "../../src/application/ports/site-authorization";
import type { TeamEvaluationRepository } from "../../src/application/ports/team-evaluation-repository";

const makeService = ({ permitted = true, admin = false }: { permitted?: boolean; admin?: boolean } = {}) => {
  const repository: TeamEvaluationRepository = {
    studentTeamOptions: vi.fn(async () => []),
    selectStudentTeam: vi.fn(async () => undefined),
    studentTeamSubmission: vi.fn(async () => []),
    publishedTeamResults: vi.fn(async () => []),
    saveStudentTeamSubmission: vi.fn(async () => ({ version: 1, updatedAt: "2026-01-01T00:00:00.000Z" })),
    teacherTeamSubmissions: vi.fn(async () => []),
    saveTeacherTeamEvaluation: vi.fn(async () => ({ total: 5, publishedAt: null })),
    guestProjectSummaries: vi.fn(async () => [])
  };
  const groups: AcademicGroupQueryPort = {
    groupsForUser: vi.fn(async () => [] as Grupo[]),
    studentsForGroup: vi.fn(async () => []),
    assertGroupAssigned: vi.fn(async () => undefined)
  };
  const authorization: SiteAuthorizationPort = {
    hasPermission: vi.fn(async () => permitted),
    isAdministrator: vi.fn(async () => admin)
  };
  return {
    service: new TeamEvaluationService(repository, groups, authorization, "20262"),
    repository,
    groups,
    authorization
  };
};

describe("TeamEvaluationService", () => {
  it("enforces evaluation permission and checks assigned group using project.evaluate semantics", async () => {
    const { service, repository, groups, authorization } = makeService();
    const actor = { id: "teacher-1", email: "teacher@example.test", name: "Ada" };

    await service.teacherTeamSubmissions(actor, "group-1");

    expect(authorization.hasPermission).toHaveBeenCalledWith(actor.id, "project.evaluate");
    expect(groups.assertGroupAssigned).toHaveBeenCalledWith(
      "group-1",
      { subject: actor.id, email: actor.email, name: actor.name },
      "20262"
    );
    expect(repository.teacherTeamSubmissions).toHaveBeenCalledWith("group-1");
  });

  it("does not query teacher data when permission is denied", async () => {
    const { service, repository, authorization } = makeService({ permitted: false });

    await expect(
      service.teacherTeamSubmissions({ id: "teacher-1", email: "teacher@example.test" }, "group-1")
    ).rejects.toMatchObject({ code: "PERMISSION_REQUIRED" } satisfies Partial<ApplicationError>);

    expect(authorization.hasPermission).toHaveBeenCalledWith("teacher-1", "project.evaluate");
    expect(repository.teacherTeamSubmissions).not.toHaveBeenCalled();
  });

  it("rejects incomplete evaluations before persistence", async () => {
    const { service, repository } = makeService();

    await expect(
      service.saveTeacherEvaluation({ id: "teacher-1", email: "teacher@example.test" }, "group-1", "project-1", 1, {
        alignmentScore: 5,
        contextScore: null,
        feasibilityScore: 4,
        evidenceScore: 5,
        observations: "",
        publish: true
      })
    ).rejects.toMatchObject({ code: "INCOMPLETE_EVALUATION" });

    expect(repository.saveTeacherTeamEvaluation).not.toHaveBeenCalled();
  });

  it("rejects oversized submissions before persistence", async () => {
    const { service, repository } = makeService();

    await expect(
      service.saveStudentSubmission("student-1", "project-1", {
        title: "x".repeat(151),
        summary: "",
        conclusions: ""
      })
    ).rejects.toMatchObject({ code: "SUBMISSION_TOO_LONG" });

    expect(repository.saveStudentTeamSubmission).not.toHaveBeenCalled();
  });

  it("limits assigned results to groups returned for the authenticated teacher", async () => {
    const { service, repository, groups, authorization } = makeService();
    vi.mocked(authorization.hasPermission).mockImplementation(
      async (_actorId, permission) => permission === "results.view_assigned"
    );
    vi.mocked(groups.groupsForUser).mockResolvedValue([{ idGrupo: "group-2" } as Grupo]);

    await service.results({ id: "teacher-1", email: "teacher@example.test" });

    expect(groups.groupsForUser).toHaveBeenCalledWith({ subject: "teacher-1", email: "teacher@example.test" }, "20262");
    expect(repository.publishedTeamResults).toHaveBeenCalledWith(["group-2"]);
  });
});
