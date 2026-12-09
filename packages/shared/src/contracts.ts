import type { CursoIntegracion, Estudiante, ProyectoPayload } from "./domain";

export const SITE_PERMISSIONS = [
  "academic.import",
  "academic.manage",
  "project.register",
  "project.evaluate",
  "results.view_assigned",
  "results.view_own",
  "results.view_all",
  "team.submit",
  "team.choose",
  "guest.summary"
] as const;

export type SitePermission = (typeof SITE_PERMISSIONS)[number];
export type SiteRole = "administrator" | "teacher" | "student" | "administrative" | "guest";
export type ConfigurableSiteRole = Exclude<SiteRole, "administrator">;
export type AssignableSiteRole = Exclude<SiteRole, "administrator">;

export interface SiteAccess {
  isAdmin: boolean;
  roles: SiteRole[];
  permissions: SitePermission[];
}

export interface SiteRoleSettings {
  code: ConfigurableSiteRole;
  label: string;
  permissions: SitePermission[];
  available: SitePermission[];
}

export interface SiteAccessOptions {
  users: Array<{ id: string; email: string; name: string; roles: SiteRole[] }>;
  projects: Array<{
    id: string;
    title: string;
    course: string;
    group: string;
    guestUserIds: string[];
  }>;
}

export interface GuestProjectAccessOptions {
  projects: SiteAccessOptions["projects"];
}

export interface AcademicIdentitySummary {
  type: "teacher" | "student";
  academicId: string;
  active: boolean;
}

export interface AcademicParticipationSummary {
  periodId: string;
  courseCode: string;
  courseName: string;
  groupId: string;
  groupNumber: string;
  role: "teacher" | "student";
  active: boolean;
}

export interface AccountSummary {
  id: string;
  displayName: string;
  email: string;
  emailVerified: boolean;
}

export interface AdminPersonDirectoryEntry {
  id: string;
  name: string;
  institutionalIdentifiers: string[];
  institutionalEmail: string | null;
  account: AccountSummary | null;
  academicIdentities: AcademicIdentitySummary[];
  participations: AcademicParticipationSummary[];
  assignedRoles: AssignableSiteRole[];
  isAdministrator: boolean;
}

export type PersonDirectoryAccountFilter = "all" | "present" | "absent" | "unverified";
export type PersonDirectoryAcademicFilter = "all" | "active" | "inactive" | "none";

export interface AdminPersonDirectoryFilters {
  periodId: string;
  account: PersonDirectoryAccountFilter;
  academic: PersonDirectoryAcademicFilter;
}

export type AdminUserDirectoryEntry = AdminPersonDirectoryEntry;

export interface AdminPersonDirectoryResponse {
  total: number;
  limit: number;
  offset: number;
  periods: string[];
  people: AdminPersonDirectoryEntry[];
}

export type AdminUserDirectoryResponse = AdminPersonDirectoryResponse;

export interface UpdateAdminUserRequest {
  name: string;
}

export interface AuthOptions {
  passwordEnabled: boolean;
  googleEnabled: boolean;
  googleDomains: string[];
}

export interface TeamSubmission {
  title: string;
  summary: string;
  conclusions: string;
}

export interface TeamEvaluation {
  alignmentScore: number | null;
  contextScore: number | null;
  feasibilityScore: number | null;
  evidenceScore: number | null;
  observations: string;
  publish: boolean;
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

export interface StudentTeamSubmission {
  projectId: string;
  projectTitle: string;
  groupId: string;
  course: string;
  groupNumber: string;
  teamNumber: number;
  teamTitle: string;
  submission: TeamSubmission | null;
  evaluation: PublishedEvaluation | null;
}

export interface PublishedTeamResult extends StudentTeamSubmission {
  evaluation: PublishedEvaluation;
}

export interface TeacherTeamSubmission {
  projectId: string;
  projectTitle: string;
  teamNumber: number;
  teamTitle: string;
  memberCount: number;
  submission: TeamSubmission | null;
  evaluation: (TeamEvaluation & { total: number | null; publishedAt: string | null }) | null;
}

export interface GuestProjectSummary {
  projectId: string;
  title: string;
  summary: string;
  teams: string[];
}

export interface ServerSettings {
  general: {
    supportContact: string;
    supportEmail: string;
    institutionalContact: string;
  };
  sessions: {
    lifetimeMinutes: number;
    refreshMinutes: number;
  };
  maintenance: {
    enabled: boolean;
    message: string;
  };
  settingsVersion: number;
  updatedAt: string;
}

export interface ServerDiagnostics {
  applicationVersion: string;
  nodeVersion: string;
  environment: string;
  uptimeSeconds: number;
  database: {
    available: boolean;
    migrationVersion: number | null;
    migrationCount: number;
    pool: { total: number; idle: number; waiting: number };
  };
  storage: { temporary: boolean; branding: boolean };
  trustProxy: string;
  paths: { application: string; temporary: string; branding: string };
}

export interface AdminAuthSettings {
  authBaseURL: string;
  allowedOrigins: string[];
  allowedDomains: string[];
  passwordEnabled: boolean;
  googleClientId: string;
  googleConfigured: boolean;
  redirectUri: string;
  settingsVersion: number;
  updatedAt: string;
}

export interface AuthSettingsUpdate {
  authBaseURL: string;
  allowedOrigins: string[];
  allowedDomains: string[];
  passwordEnabled: boolean;
  googleClientId: string;
  googleClientSecret?: string;
  clearGoogleClient?: boolean;
}

export type AdminEntity = "teacher" | "student" | "course" | "group" | "enrollment";

export interface AdminImport {
  importId: string;
  period: string | null;
  status: "parsing" | "ready" | "invalid" | "applied" | "failed" | "legacy";
  uploadedAt: string;
  appliedAt: string | null;
  sourceRows: number;
  errorRows: number;
  progressRows: number;
  progressPhase: string | null;
  summary: AcademicLoadSummary | Record<string, unknown>;
  failureReason: string | null;
}

export interface AcademicLoadSummary {
  period: string | null;
  periods: string[];
  sourceRows: number;
  acceptedRows: number;
  rejectedRows: number;
  duplicateRows: number;
  warningCount: number;
  studentsSeen: number;
  studentsCreated: number;
  studentsUpdated: number;
  studentsUnchanged: number;
  studentsRejected: number;
  teachersSeen: number;
  teachersCreated: number;
  teachersUpdated: number;
  teachersUnchanged: number;
  teachersRejected: number;
  coursesSeen: number;
  coursesCreated: number;
  coursesUpdated: number;
  coursesUnchanged: number;
  coursesRejected: number;
  groupsSeen: number;
  groupsCreated: number;
  groupsUpdated: number;
  groupsUnchanged: number;
  groupsRejected: number;
  enrollmentsSeen: number;
  newEnrollments: number;
  changedEnrollments: number;
  unchangedEnrollments: number;
  enrollmentsRejected: number;
  cancelledEnrollments: number;
  overrideDiscrepancies: number;
  unreportedActiveEnrollments: number;
}

export interface SiteBrandingTheme {
  primary: string;
  pageBackground: string;
  surface: string;
  text: string;
  muted: string;
  border: string;
}

export const DEFAULT_SITE_BRANDING_THEME: SiteBrandingTheme = {
  primary: "#664ba1",
  pageBackground: "#f1eff5",
  surface: "#ffffff",
  text: "#2b2b2b",
  muted: "#6e6878",
  border: "#d1c3e2"
};

export interface SiteBrandingResponse {
  logoUrl: string | null;
  bannerUrl: string | null;
  theme: SiteBrandingTheme;
}

export interface StudentListResponse {
  estudiantes: Estudiante[];
}

export interface CourseSearchResponse {
  cursos: CursoIntegracion[];
}

export interface SaveProjectResponse {
  status: string;
  idProyectoAula: string;
  actualizado: boolean;
  version: number;
}

export interface SaveDraftRequest {
  payload: ProyectoPayload;
  expectedDraftVersion?: number;
}

export interface SiteRoleSettingsResponse {
  roles: SiteRoleSettings[];
}

export interface UpdateRolePermissionsRequest {
  permissions: SitePermission[];
}

export interface UpdateUserRoleRequest {
  role: AssignableSiteRole;
  assign: boolean;
}

export interface UpdateUserRolesRequest {
  roles: AssignableSiteRole[];
}

export interface GuestProjectAccessRequest {
  authUserId: string;
  projectId: string;
  assigned: boolean;
}

export interface SaveStudentSubmissionResponse {
  version: number;
  updatedAt: string;
}

export interface TeacherEvaluationsResponse {
  teams: TeacherTeamSubmission[];
}

export interface SaveTeacherEvaluationRequest extends TeamEvaluation {
  projectId: string;
}

export interface SaveTeacherEvaluationResponse {
  total: number | null;
  publishedAt: string | null;
}

export interface CleanupServerResponse {
  expiredSessions: number;
  temporaryUploads: number;
}

export interface DeleteResponse {
  deleted: boolean;
}

export interface RemoveResponse {
  removed: boolean;
}

export interface SaveResponse {
  saved: boolean;
}

export interface UpdateResponse {
  updated: boolean;
}

export interface SelectStudentTeamRequest {
  projectId: string;
  teamNumber: number;
}

export interface SelectResponse {
  selected: boolean;
}

export interface ImportRowsResponse {
  total: number;
  rows: Array<Record<string, unknown>>;
}

export interface ApplyAcademicImportResponse {
  import: AdminImport;
  written: Record<string, number>;
}

export interface AdminRecordsResponse {
  total: number;
  records: Array<Record<string, unknown>>;
}

export interface WriteAdminRecordRequest {
  entity: AdminEntity;
  key: Record<string, string>;
  fields: Record<string, string>;
}

export interface AdminAuditResponse {
  total: number;
  rows: Array<Record<string, unknown>>;
}

export interface AdminImportUploadResponse {
  importId: string;
  status: "parsing";
}
