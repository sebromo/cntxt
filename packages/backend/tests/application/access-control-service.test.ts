import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccessControlService } from "../../src/application/access-control/access-control-service";
import type { AccessControlRepository } from "../../src/application/ports/access-control-repository";
import type { SiteAccess } from "../../src/domain/access-control/policy";

const access: SiteAccess = { isAdmin: false, roles: ["guest"], permissions: ["guest.summary"] };

const repositoryMock = () => {
  const repository = {
    siteAccessForUser: vi.fn(async () => access),
    isAdministrator: vi.fn(async () => false),
    configuredRolePermissions: vi.fn(async () => [{ role: "guest" as const, permission: "guest.summary" as const }]),
    siteAccessOptions: vi.fn(async () => ({ users: [], students: [], projects: [] })),
    updateRolePermissions: vi.fn(async () => undefined),
    updateUserRole: vi.fn(async () => undefined),
    linkStudentIdentity: vi.fn(async () => undefined),
    unlinkStudentIdentity: vi.fn(async () => undefined),
    updateGuestProjectAccess: vi.fn(async () => undefined),
    recordBrandingChange: vi.fn(async () => undefined)
  } satisfies AccessControlRepository;
  return repository;
};

describe("AccessControlService", () => {
  beforeEach(() => vi.clearAllMocks());

  it("uses domain access policy for allowed and denied permission checks", async () => {
    const repository = repositoryMock();
    const service = new AccessControlService(repository);

    await expect(service.hasPermission("user-1", "guest.summary")).resolves.toBe(true);
    await expect(service.hasPermission("user-1", "academic.import")).resolves.toBe(false);
    expect(repository.siteAccessForUser).toHaveBeenCalledTimes(2);
  });

  it("rejects role-permission assignments outside the role's capability", async () => {
    const repository = repositoryMock();
    const service = new AccessControlService(repository);

    await expect(service.updateRolePermissions("admin-1", "guest", ["academic.import"])).rejects.toMatchObject({
      code: "INVALID_ROLE_PERMISSIONS"
    });
    expect(repository.updateRolePermissions).not.toHaveBeenCalled();
  });

  it("permits explicitly assignable roles and rejects roles derived from academic links", async () => {
    const repository = repositoryMock();
    const service = new AccessControlService(repository);

    await service.updateUserRole("admin-1", "user-2", "guest", true);
    await expect(service.updateUserRole("admin-1", "user-2", "teacher", true)).rejects.toMatchObject({
      code: "INVALID_ROLE"
    });
    expect(repository.updateUserRole).toHaveBeenCalledOnce();
  });
});
