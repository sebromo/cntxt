import type { AuthUser } from "@cntxt/shared";
import { ApplicationError } from "../errors";
import type {
  AcademicCatalogQueryPort,
  AcademicGroupQueryPort,
  CurriculumQueryPort,
  IntegrationCourseQueryPort
} from "../ports/academic-data";
import type { SiteAuthorizationPort } from "../ports/site-authorization";
import type { SitePermission } from "../../domain/access-control/policy";

export interface AcademicDataActor {
  id: string;
  email: string;
  name?: string;
}

const authUserFor = (actor: AcademicDataActor): AuthUser => ({
  subject: actor.id,
  email: actor.email,
  ...(actor.name === undefined ? {} : { name: actor.name })
});

export class AcademicDataService {
  constructor(
    private readonly catalogsRepository: AcademicCatalogQueryPort,
    private readonly groupsRepository: AcademicGroupQueryPort,
    private readonly curriculumRepository: CurriculumQueryPort,
    private readonly integrationCoursesRepository: IntegrationCourseQueryPort,
    private readonly authorization: SiteAuthorizationPort,
    private readonly enrollmentPeriod: string
  ) {}

  async teacherContext(actor: AcademicDataActor) {
    await this.requireAnyPermission(actor.id, ["project.register", "project.evaluate"]);
    const user = authUserFor(actor);
    const groups = await this.groupsRepository.groupsForUser(user, this.enrollmentPeriod);
    const first = groups[0];
    return {
      docente: {
        idDocente: first?.idDocente ?? "",
        nombreDocente: first?.nombreDocente ?? actor.name ?? "",
        apellidoDocente: first?.apellidoDocente ?? "",
        emailDocenteInstitucional: actor.email
      },
      grupos: groups
    };
  }

  async groupsForAssignedResults(actor: AcademicDataActor) {
    await this.requirePermission(actor.id, "results.view_assigned");
    return this.groupsRepository.groupsForUser(authUserFor(actor), this.enrollmentPeriod);
  }

  async catalogs(actorId: string) {
    await this.requirePermission(actorId, "project.register");
    return this.catalogsRepository.catalogs();
  }

  async curriculum(actorId: string, courseCode: string) {
    await this.requirePermission(actorId, "project.register");
    const curriculum = await this.curriculumRepository.curriculum(courseCode);
    if (!curriculum) throw new ApplicationError("CURRICULUM_NOT_FOUND", "No existe el currículo solicitado.");
    return curriculum;
  }

  async studentsForGroup(actor: AcademicDataActor, groupId: string) {
    await this.requirePermission(actor.id, "project.register");
    return this.groupsRepository.studentsForGroup(groupId, authUserFor(actor), this.enrollmentPeriod);
  }

  async searchIntegrationCourses(actorId: string, criterion: string) {
    await this.requirePermission(actorId, "project.register");
    const normalized = criterion.trim();
    if (normalized.length < 2) {
      throw new ApplicationError("QUERY_TOO_SHORT", "El criterio debe tener al menos dos caracteres.");
    }
    return this.integrationCoursesRepository.searchCourses(normalized, this.enrollmentPeriod);
  }

  private async requirePermission(actorId: string, permission: SitePermission) {
    if (!(await this.authorization.hasPermission(actorId, permission))) {
      throw new ApplicationError("PERMISSION_REQUIRED", "No tienes permiso para realizar esta acción.");
    }
  }

  private async requireAnyPermission(actorId: string, permissions: readonly SitePermission[]): Promise<void> {
    for (const permission of permissions) {
      if (await this.authorization.hasPermission(actorId, permission)) return;
    }
    throw new ApplicationError("PERMISSION_REQUIRED", "No tienes permiso para realizar esta acción.");
  }
}
