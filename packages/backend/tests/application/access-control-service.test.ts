import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccessControlService } from "../../src/application/access-control/access-control-service";
import { ApplicationError } from "../../src/application/errors";
import type { AccessControlRepository } from "../../src/application/ports/access-control-repository";
import type { SiteAccess } from "../../src/domain/access-control/policy";

const access: SiteAccess = { isAdmin: false, roles: ["guest"], permissions: ["guest.summary"] };

const repositoryMock = (administrator = false) => {
  const repository = {
    siteAccessForUser: vi.fn(async () => access),
    reconcileAcademicIdentity: vi.fn(async () => undefined),
    reconcileAcademicIdentities: vi.fn(async () => undefined),
    isAdministrator: vi.fn(async (authUserId: string) => Boolean(administrator && authUserId)),
    configuredRolePermissions: vi.fn(async () => [{ role: "guest" as const, permission: "guest.summary" as const }]),
    siteAccessOptions: vi.fn(async () => ({ users: [], projects: [] })),
    guestProjectOptions: vi.fn(async () => []),
    userDirectory: vi.fn(async () => ({ total: 0, limit: 50, offset: 0, periods: [], people: [] })),
    updateUserName: vi.fn(async () => undefined),
    updateRolePermissions: vi.fn(async () => undefined),
    updateUserRole: vi.fn(async () => undefined),
    updateAdministratorRole: vi.fn(async () => undefined),
    updateAdministratorIdentity: vi.fn(async () => undefined),
    updateGuestProjectAccess: vi.fn(async () => undefined),
    recordBrandingChange: vi.fn(async () => undefined)
  } satisfies AccessControlRepository;
  return repository;
};

const administratorOperations = (service: AccessControlService) =>
  [
    ["roleSettings", () => service.roleSettings("admin-1"), "configuredRolePermissions"],
    ["siteAccessOptions", () => service.siteAccessOptions("admin-1"), "siteAccessOptions"],
    ["guestProjectOptions", () => service.guestProjectOptions("admin-1"), "guestProjectOptions"],
    ["userDirectory", () => service.userDirectory("admin-1", "", "all", 50, 0), "userDirectory"],
    ["updateUserName", () => service.updateUserName("admin-1", "user-2", "Person"), "updateUserName"],
    [
      "updateRolePermissions",
      () => service.updateRolePermissions("admin-1", "guest", ["guest.summary"]),
      "updateRolePermissions"
    ],
    ["updateUserRole", () => service.updateUserRole("admin-1", "user-2", "guest", true), "updateUserRole"],
    [
      "updateAdministratorRole",
      () => service.updateAdministratorRole("admin-1", "user-2", true),
      "updateAdministratorRole"
    ],
    [
      "updateAdministratorIdentity",
      () =>
        service.updateAdministratorIdentity(
          "admin-1",
          "admin-2",
          { email: "old@example.test", name: "Old Name" },
          { email: "new@example.test", name: "New Name" }
        ),
      "updateAdministratorIdentity"
    ],
    [
      "updateGuestProjectAccess",
      () => service.updateGuestProjectAccess("admin-1", "user-2", "project-1", true),
      "updateGuestProjectAccess"
    ]
  ] as const;
const administratorOperationNames = [
  "roleSettings",
  "siteAccessOptions",
  "guestProjectOptions",
  "userDirectory",
  "updateUserName",
  "updateRolePermissions",
  "updateUserRole",
  "updateAdministratorRole",
  "updateAdministratorIdentity",
  "updateGuestProjectAccess"
] as const;

describe("AccessControlService", () => {
  beforeEach(() => vi.clearAllMocks());

  it("uses domain access policy for allowed and denied permission checks", async () => {
    const repository = repositoryMock();
    const service = new AccessControlService(repository);

    await expect(service.hasPermission("user-1", "guest.summary")).resolves.toBe(true);
    await expect(service.hasPermission("user-1", "academic.import")).resolves.toBe(false);
    expect(repository.siteAccessForUser).toHaveBeenCalledTimes(2);
  });

  it("keeps authenticated users' own access lookup independent of administrator authorization", async () => {
    const repository = repositoryMock();
    const service = new AccessControlService(repository);

    await expect(service.siteAccessForUser("user-1")).resolves.toEqual(access);
    expect(repository.isAdministrator).not.toHaveBeenCalled();
    expect(repository.siteAccessForUser).toHaveBeenCalledWith("user-1");
  });

  it.each(administratorOperationNames)("rejects a non-administrator from %s before repository work", async (name) => {
    const repository = repositoryMock();
    const service = new AccessControlService(repository);
    const operation = administratorOperations(service).find(([operationName]) => operationName === name);
    if (!operation) throw new Error(`Missing administrator operation: ${name}`);
    const [, invoke, repositoryMethod] = operation;

    await expect(invoke()).rejects.toMatchObject({ code: "ADMIN_REQUIRED" });
    expect(repository[repositoryMethod]).not.toHaveBeenCalled();
  });

  it.each(administratorOperationNames)("allows an administrator to perform %s", async (name) => {
    const repository = repositoryMock(true);
    const service = new AccessControlService(repository);
    const operation = administratorOperations(service).find(([operationName]) => operationName === name);
    if (!operation) throw new Error(`Missing administrator operation: ${name}`);
    const [, invoke, repositoryMethod] = operation;

    await invoke();
    expect(repository.isAdministrator).toHaveBeenCalledWith("admin-1");
    switch (repositoryMethod) {
      case "configuredRolePermissions":
        expect(repository.configuredRolePermissions).toHaveBeenCalledOnce();
        break;
      case "siteAccessOptions":
        expect(repository.siteAccessOptions).toHaveBeenCalledOnce();
        break;
      case "guestProjectOptions":
        expect(repository.guestProjectOptions).toHaveBeenCalledOnce();
        break;
      case "userDirectory":
        expect(repository.userDirectory).toHaveBeenCalledWith("", "all", 50, 0, {
          periodId: "",
          account: "all",
          academic: "all"
        });
        break;
      case "updateUserName":
        expect(repository.updateUserName).toHaveBeenCalledWith("admin-1", "user-2", "Person");
        break;
      case "updateRolePermissions":
        expect(repository.updateRolePermissions).toHaveBeenCalledWith("admin-1", "guest", ["guest.summary"]);
        break;
      case "updateUserRole":
        expect(repository.updateUserRole).toHaveBeenCalledWith("admin-1", "user-2", "guest", true);
        break;
      case "updateAdministratorRole":
        expect(repository.updateAdministratorRole).toHaveBeenCalledWith("admin-1", "user-2", true);
        break;
      case "updateAdministratorIdentity":
        expect(repository.updateAdministratorIdentity).toHaveBeenCalledWith(
          "admin-1",
          "admin-2",
          { email: "old@example.test", name: "Old Name" },
          { email: "new@example.test", name: "New Name" }
        );
        break;
      case "updateGuestProjectAccess":
        expect(repository.updateGuestProjectAccess).toHaveBeenCalledWith("admin-1", "user-2", "project-1", true);
        break;
    }
  });

  it("rejects invalid actor identifiers without querying administrator status", async () => {
    const repository = repositoryMock(true);
    const service = new AccessControlService(repository);

    await expect(service.roleSettings(" ")).rejects.toBeInstanceOf(ApplicationError);
    await expect(service.roleSettings(" ")).rejects.toMatchObject({ code: "ADMIN_REQUIRED" });
    expect(repository.isAdministrator).not.toHaveBeenCalled();
  });

  it("rejects role-permission assignments outside the role's capability", async () => {
    const repository = repositoryMock(true);
    const service = new AccessControlService(repository);

    await expect(service.updateRolePermissions("admin-1", "guest", ["academic.import"])).rejects.toMatchObject({
      code: "INVALID_ROLE_PERMISSIONS"
    });

    expect(repository.updateRolePermissions).not.toHaveBeenCalled();
  });

  it("validates the user-directory role filter and bounds pagination", async () => {
    const repository = repositoryMock(true);
    const service = new AccessControlService(repository);

    await expect(service.userDirectory("admin-1", "Sebas", "invalid", 50, 0)).rejects.toMatchObject({
      code: "INVALID_USER_ROLE_FILTER"
    });
    await expect(service.userDirectory("admin-1", "x".repeat(201), "all", 50, 0)).rejects.toMatchObject({
      code: "INVALID_USER_SEARCH"
    });
    await service.userDirectory("admin-1", "Sebas", "student", 1000, -20);
    expect(repository.userDirectory).toHaveBeenCalledWith("Sebas", "student", 100, 0, {
      periodId: "",
      account: "all",
      academic: "all"
    });
  });

  it("permits only administrative and guest assignments, never academic or administrator roles", async () => {
    const repository = repositoryMock(true);
    const service = new AccessControlService(repository);

    await service.updateUserRole("admin-1", "user-2", "guest", true);
    await service.updateUserRole("admin-1", "user-2", "administrative", true);
    for (const role of ["teacher", "student", "administrator"]) {
      await expect(service.updateUserRole("admin-1", "user-2", role, true)).rejects.toMatchObject({
        code: "INVALID_ROLE"
      });
    }

    expect(repository.updateUserRole).toHaveBeenCalledTimes(2);
    expect(repository.updateUserRole).toHaveBeenNthCalledWith(1, "admin-1", "user-2", "guest", true);
    expect(repository.updateUserRole).toHaveBeenNthCalledWith(2, "admin-1", "user-2", "administrative", true);
  });

  it("normalizes and validates a user's editable profile name", async () => {
    const repository = repositoryMock(true);
    const service = new AccessControlService(repository);

    await service.updateUserName("admin-1", "user-2", "  Nombre nuevo  ");
    expect(repository.updateUserName).toHaveBeenCalledWith("admin-1", "user-2", "Nombre nuevo");
    await expect(service.updateUserName("admin-1", "user-2", " ")).rejects.toMatchObject({
      code: "INVALID_USER_PROFILE"
    });
    await expect(service.updateUserName("admin-1", "user-2", "x".repeat(201))).rejects.toMatchObject({
      code: "INVALID_USER_PROFILE"
    });
  });

  it("only records an identity change for an active administrator", async () => {
    const repository = repositoryMock(true);
    repository.isAdministrator.mockImplementation(async (id) => id === "admin-1");
    const service = new AccessControlService(repository);

    await expect(
      service.updateAdministratorIdentity(
        "admin-1",
        "user-2",
        { email: "old@example.test", name: "Old Name" },
        { email: "new@example.test", name: "New Name" }
      )
    ).rejects.toMatchObject({ code: "ADMIN_REQUIRED" });
    expect(repository.updateAdministratorIdentity).not.toHaveBeenCalled();
  });
});
