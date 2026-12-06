import type { AuthUser } from "@cntxt/shared";
import type { BackendEnv } from "../../../env";
import { hasSitePermission } from "../../../access-control";
import type {
  ProjectActor,
  ProjectPermissionPort,
  ProjectRepository
} from "../../../application/ports/project-repository";
import { CntxtRepository } from "./cntxt";

const asAuthUser = (actor: ProjectActor): AuthUser => ({
  subject: actor.id,
  email: actor.email,
  ...(actor.name === undefined ? {} : { name: actor.name })
});

export class PostgresProjectRepository implements ProjectRepository, ProjectPermissionPort {
  private readonly legacyRepository: CntxtRepository;

  constructor(private readonly env: BackendEnv) {
    this.legacyRepository = new CntxtRepository(env);
  }

  hasPermission(actorId: string, permission: "project.register"): Promise<boolean> {
    return hasSitePermission(this.env, actorId, permission);
  }

  projectForGroup(groupId: string, actor: ProjectActor) {
    return this.legacyRepository.projectForGroup(groupId, asAuthUser(actor));
  }

  projectDraftForGroup(groupId: string, actor: ProjectActor) {
    return this.legacyRepository.projectDraftForGroup(groupId, asAuthUser(actor));
  }

  projectDraftsForUser(actor: ProjectActor) {
    return this.legacyRepository.projectDraftsForUser(asAuthUser(actor));
  }

  saveDraft(
    payload: Parameters<ProjectRepository["saveDraft"]>[0],
    actor: ProjectActor,
    expectedDraftVersion?: number
  ) {
    return this.legacyRepository.saveDraft(payload, asAuthUser(actor), expectedDraftVersion);
  }

  saveProject(payload: Parameters<ProjectRepository["saveProject"]>[0], actor: ProjectActor) {
    return this.legacyRepository.saveProject(payload, asAuthUser(actor));
  }
}
