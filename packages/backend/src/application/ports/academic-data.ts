import type { Catalogos, Curriculo, CursoIntegracion, Estudiante, Grupo, AuthUser } from "@cntxt/shared";

export interface AcademicCatalogQueryPort {
  catalogs(): Promise<Catalogos>;
}

export interface AcademicGroupQueryPort {
  groupsForUser(user: AuthUser, period: string): Promise<Grupo[]>;
  studentsForGroup(groupId: string, user: AuthUser, period: string): Promise<Estudiante[]>;
  assertGroupAssigned(groupId: string, user: AuthUser, period: string): Promise<void>;
}

export interface CurriculumQueryPort {
  curriculum(courseCode: string): Promise<Curriculo | null>;
}

export interface IntegrationCourseQueryPort {
  searchCourses(criterion: string, period: string): Promise<CursoIntegracion[]>;
}
