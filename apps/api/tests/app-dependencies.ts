import pino from "pino";
import { vi } from "vitest";
import type { BackendEnv } from "@cntxt/backend";
import type { AppDependencies } from "../src/app";
import type { createAuth } from "../src/auth";

type ServiceKey =
  | "oauthSettings"
  | "serverAdministration"
  | "projects"
  | "academicAdministration"
  | "accessControl"
  | "academicData"
  | "academicImports"
  | "teamEvaluation"
  | "branding";

export type TestAppDependencyOverrides = Omit<Partial<AppDependencies>, ServiceKey> & {
  [Key in ServiceKey]?: Partial<AppDependencies[Key]>;
};

const unimplemented = async (): Promise<never> => {
  throw new Error("Test application dependency was not configured.");
};

const authEnv = {
  ALLOWED_ORIGIN: "https://cntxt.example",
  PERIODO_MATRICULAS: "CNTXT-TEST-2026",
  PERIODO_OPERATIVO: "CNTXT-TEST-2026",
  GOOGLE_ALLOWED_DOMAIN: "example.test"
} as BackendEnv;

const unconfiguredCsvReader: AppDependencies["academicCsvReader"] = () => ({
  [Symbol.asyncIterator]: () => ({
    next: async () => {
      throw new Error("Test academic CSV reader was not configured.");
    }
  })
});

const defaultDependencies = {
  env: authEnv,
  logger: pino({ level: "silent" }),
  auth: {
    snapshot: () => ({
      auth: {
        api: {
          getSession: vi.fn(async () => null)
        }
      } as unknown as ReturnType<typeof createAuth>,
      allowedOrigins: [authEnv.ALLOWED_ORIGIN],
      allowedDomains: ["example.test"],
      passwordEnabled: false,
      googleEnabled: false
    })
  },
  oauthSettings: {
    read: vi.fn(unimplemented),
    update: vi.fn(unimplemented)
  },
  serverAdministration: {
    maintenanceStatus: vi.fn(async () => ({ enabled: false, message: "" })),
    read: vi.fn(unimplemented),
    updateGeneral: vi.fn(unimplemented),
    updateSessions: vi.fn(unimplemented),
    updateMaintenance: vi.fn(unimplemented),
    cleanup: vi.fn(unimplemented),
    diagnosticsFor: vi.fn(unimplemented)
  },
  projects: {
    draftsForUser: vi.fn(unimplemented),
    saveDraft: vi.fn(unimplemented),
    projectForGroup: vi.fn(unimplemented),
    saveProject: vi.fn(unimplemented)
  },
  academicAdministration: {
    listRecords: vi.fn(unimplemented),
    writeRecord: vi.fn(unimplemented),
    removeOverride: vi.fn(unimplemented),
    auditHistory: vi.fn(unimplemented),
    identityOptions: vi.fn(unimplemented),
    linkTeacherIdentity: vi.fn(unimplemented),
    unlinkTeacherIdentity: vi.fn(unimplemented)
  },
  accessControl: {
    siteAccessForUser: vi.fn(unimplemented),
    reconcileAcademicIdentity: vi.fn(async () => undefined),
    isAdministrator: vi.fn(async () => false),
    roleSettings: vi.fn(unimplemented),
    userDirectory: vi.fn(unimplemented),
    updateUserName: vi.fn(unimplemented),
    updateRolePermissions: vi.fn(unimplemented),
    siteAccessOptions: vi.fn(unimplemented),
    updateUserRole: vi.fn(unimplemented),
    linkStudentIdentity: vi.fn(unimplemented),
    unlinkStudentIdentity: vi.fn(unimplemented),
    updateGuestProjectAccess: vi.fn(unimplemented)
  },
  academicData: {
    teacherContext: vi.fn(unimplemented),
    catalogs: vi.fn(unimplemented),
    curriculum: vi.fn(unimplemented),
    studentsForGroup: vi.fn(unimplemented),
    searchIntegrationCourses: vi.fn(unimplemented)
  },
  databaseHealth: {
    ping: vi.fn(async () => undefined)
  },
  academicImports: {
    list: vi.fn(unimplemented),
    get: vi.fn(unimplemented),
    delete: vi.fn(unimplemented),
    rows: vi.fn(unimplemented),
    refreshPreview: vi.fn(unimplemented),
    apply: vi.fn(unimplemented),
    authorize: vi.fn(unimplemented),
    prepare: vi.fn(unimplemented)
  },
  academicCsvReader: unconfiguredCsvReader,
  teamEvaluation: {
    studentTeamOptions: vi.fn(unimplemented),
    selectStudentTeam: vi.fn(unimplemented),
    studentSubmissions: vi.fn(unimplemented),
    saveStudentSubmission: vi.fn(unimplemented),
    teacherTeamSubmissions: vi.fn(unimplemented),
    saveTeacherEvaluation: vi.fn(unimplemented),
    guestProjectSummaries: vi.fn(unimplemented),
    results: vi.fn(unimplemented)
  },
  branding: {
    assertAdministrator: vi.fn(unimplemented),
    siteBranding: vi.fn(unimplemented),
    readLogo: vi.fn(unimplemented),
    readBanner: vi.fn(unimplemented),
    updateLogo: vi.fn(unimplemented),
    removeLogo: vi.fn(unimplemented),
    updateBanner: vi.fn(unimplemented),
    removeBanner: vi.fn(unimplemented),
    updateTheme: vi.fn(unimplemented)
  }
} satisfies AppDependencies;

const mergeService = <Service extends object>(defaults: Service, overrides?: Partial<Service>): Service => {
  const merged = Object.create(Object.getPrototypeOf(overrides ?? defaults)) as Service;
  for (const key of Object.keys(defaults) as Array<keyof Service>) {
    if (!overrides || !(key in overrides)) {
      Object.defineProperty(merged, key, {
        value: defaults[key],
        writable: true,
        enumerable: true,
        configurable: true
      });
    }
  }
  if (overrides) Object.assign(merged, overrides);
  return merged;
};

export const createTestAppDependencies = (overrides: TestAppDependencyOverrides = {}): AppDependencies => {
  const {
    oauthSettings,
    serverAdministration,
    projects,
    academicAdministration,
    accessControl,
    academicData,
    academicImports,
    teamEvaluation,
    branding,
    ...commonOverrides
  } = overrides;

  return {
    ...defaultDependencies,
    ...commonOverrides,
    oauthSettings: mergeService(defaultDependencies.oauthSettings, oauthSettings),
    serverAdministration: mergeService(defaultDependencies.serverAdministration, serverAdministration),
    projects: mergeService(defaultDependencies.projects, projects),
    academicAdministration: mergeService(defaultDependencies.academicAdministration, academicAdministration),
    accessControl: mergeService(defaultDependencies.accessControl, accessControl),
    academicData: mergeService(defaultDependencies.academicData, academicData),
    academicImports: mergeService(defaultDependencies.academicImports, academicImports),
    teamEvaluation: mergeService(defaultDependencies.teamEvaluation, teamEvaluation),
    branding: mergeService(defaultDependencies.branding, branding)
  };
};
