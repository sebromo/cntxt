import type { ProyectoAula, ProyectoBorrador, ProyectoBorradorResumen, ProyectoPayload } from "@cntxt/shared";

export interface ProjectActor {
  id: string;
  email: string;
  name?: string;
}

export interface ProjectRepository {
  projectForGroup(groupId: string, actor: ProjectActor): Promise<ProyectoAula | null>;
  projectDraftForGroup(groupId: string, actor: ProjectActor): Promise<ProyectoBorrador | null>;
  projectDraftsForUser(actor: ProjectActor): Promise<ProyectoBorradorResumen[]>;
  saveDraft(payload: ProyectoPayload, actor: ProjectActor, expectedDraftVersion?: number): Promise<ProyectoBorrador>;
  saveProject(
    payload: ProyectoPayload,
    actor: ProjectActor
  ): Promise<{ id: string; updated: boolean; version: number }>;
}

export interface ProjectPermissionPort {
  hasPermission(actorId: string, permission: "project.register"): Promise<boolean>;
}
