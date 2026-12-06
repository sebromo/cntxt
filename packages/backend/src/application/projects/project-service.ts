import type { ProyectoPayload } from "@cntxt/shared";
import { ApplicationError } from "../errors";
import type { ProjectActor, ProjectPermissionPort, ProjectRepository } from "../ports/project-repository";
import { normalizeProjectDraftPayload, parseProjectPayload } from "../../domain/projects/project-policy";

export class ProjectService {
  constructor(
    private readonly repository: ProjectRepository,
    private readonly permissions: ProjectPermissionPort
  ) {}

  async projectForGroup(groupId: string, actor: ProjectActor) {
    await this.requireRegistrationPermission(actor);
    const [project, draft] = await Promise.all([
      this.repository.projectForGroup(groupId, actor),
      this.repository.projectDraftForGroup(groupId, actor)
    ]);
    return { existe: project !== null, proyecto: project, borrador: draft };
  }

  async saveDraft(groupId: string, value: unknown, actor: ProjectActor, expectedDraftVersion?: number) {
    await this.requireRegistrationPermission(actor);
    if (expectedDraftVersion !== undefined && (!Number.isInteger(expectedDraftVersion) || expectedDraftVersion < 1)) {
      throw new ApplicationError("INVALID_DRAFT_VERSION", "La versión del borrador no es válida.");
    }
    const payload = normalizeProjectDraftPayload(value, groupId);
    return this.repository.saveDraft(payload, actor, expectedDraftVersion);
  }

  async saveProject(groupId: string, value: unknown, actor: ProjectActor) {
    await this.requireRegistrationPermission(actor);
    const payload: ProyectoPayload = parseProjectPayload(value);
    if (payload.idGrupo !== groupId) {
      throw new ApplicationError("GROUP_MISMATCH", "El grupo del cuerpo no coincide con la ruta.");
    }
    return this.repository.saveProject(payload, actor);
  }

  async draftsForUser(actor: ProjectActor) {
    return this.repository.projectDraftsForUser(actor);
  }

  private async requireRegistrationPermission(actor: ProjectActor): Promise<void> {
    if (!(await this.permissions.hasPermission(actor.id, "project.register"))) {
      throw new ApplicationError("PERMISSION_REQUIRED", "No tienes permiso para realizar esta acción.");
    }
  }
}
