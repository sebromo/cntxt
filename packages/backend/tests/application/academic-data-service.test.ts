import { describe, expect, it, vi } from "vitest";
import type { Catalogos, CursoIntegracion, Curriculo, Estudiante, Grupo } from "@cntxt/shared";
import { ApplicationError } from "../../src/application/errors";
import { AcademicDataService } from "../../src/application/academic-data/academic-data-service";
import type {
  AcademicCatalogQueryPort,
  AcademicGroupQueryPort,
  CurriculumQueryPort,
  IntegrationCourseQueryPort
} from "../../src/application/ports/academic-data";
import type { SiteAuthorizationPort } from "../../src/application/ports/site-authorization";

const catalogs: Catalogos = {
  EvidenciasProducto: [],
  EvidenciasDesempeno: [],
  ModalidadesMuestra: [],
  LineasInvestigacion: [],
  AgendaCTEIEx: [],
  ContextoProyectos: []
};

const makeService = (hasPermission = true) => {
  const groups: Grupo[] = [];
  const courses: CursoIntegracion[] = [];
  const catalogRepository: AcademicCatalogQueryPort = { catalogs: vi.fn(async () => catalogs) };
  const groupRepository: AcademicGroupQueryPort = {
    groupsForUser: vi.fn(async () => groups),
    studentsForGroup: vi.fn(async () => [] as Estudiante[]),
    assertGroupAssigned: vi.fn(async () => undefined)
  };
  const curriculumRepository: CurriculumQueryPort = {
    curriculum: vi.fn(async () => null as Curriculo | null)
  };
  const courseRepository: IntegrationCourseQueryPort = {
    searchCourses: vi.fn(async () => courses)
  };
  const authorization: SiteAuthorizationPort = {
    hasPermission: vi.fn(async () => hasPermission),
    isAdministrator: vi.fn(async () => false)
  };
  return {
    service: new AcademicDataService(
      catalogRepository,
      groupRepository,
      curriculumRepository,
      courseRepository,
      authorization,
      "20262"
    ),
    catalogRepository,
    groupRepository,
    courseRepository,
    authorization
  };
};

describe("AcademicDataService", () => {
  it("checks project registration permission before returning catalogs", async () => {
    const { service, catalogRepository, authorization } = makeService(false);

    await expect(service.catalogs("user-1")).rejects.toMatchObject({
      code: "PERMISSION_REQUIRED"
    } satisfies Partial<ApplicationError>);
    expect(authorization.hasPermission).toHaveBeenCalledWith("user-1", "project.register");
    expect(catalogRepository.catalogs).not.toHaveBeenCalled();
  });

  it("uses the current enrollment period and normalized integration-course query", async () => {
    const { service, courseRepository } = makeService();

    await service.searchIntegrationCourses("user-1", "  me00 ");

    expect(courseRepository.searchCourses).toHaveBeenCalledWith("me00", "20262");
  });

  it("requires the assigned-results permission before looking up teacher groups", async () => {
    const { service, groupRepository, authorization } = makeService(false);

    await expect(
      service.groupsForAssignedResults({ id: "user-1", email: "teacher@example.test" })
    ).rejects.toMatchObject({ code: "PERMISSION_REQUIRED" });
    expect(authorization.hasPermission).toHaveBeenCalledWith("user-1", "results.view_assigned");
    expect(groupRepository.groupsForUser).not.toHaveBeenCalled();
  });
});
