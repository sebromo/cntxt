import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SITE_BRANDING_THEME } from "@cntxt/shared";
import { ApplicationError } from "../../src/application/errors";
import { BrandingService } from "../../src/application/branding/branding-service";
import type { BrandingAuditPort, BrandingStoragePort } from "../../src/application/ports/branding-storage";
import type { SiteAuthorizationPort } from "../../src/application/ports/site-authorization";

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const makeService = (isAdministrator = true) => {
  const storage: BrandingStoragePort = {
    logoExists: vi.fn(async () => false),
    readLogo: vi.fn(async () => null),
    replaceLogo: vi.fn(async () => undefined),
    removeLogo: vi.fn(async () => true),
    readBanner: vi.fn(async () => null),
    replaceBanner: vi.fn(async () => undefined),
    removeBanner: vi.fn(async () => false),
    readTheme: vi.fn(async () => null),
    replaceTheme: vi.fn(async () => undefined)
  };
  const authorization: SiteAuthorizationPort = {
    hasPermission: vi.fn(async () => true),
    isAdministrator: vi.fn(async () => isAdministrator)
  };
  const audit: BrandingAuditPort = { recordBrandingChange: vi.fn(async () => undefined) };
  return { service: new BrandingService(storage, authorization, audit), storage, authorization, audit };
};

describe("BrandingService", () => {
  it("requires site administrator authorization before replacing a logo", async () => {
    const { service, storage, authorization } = makeService(false);

    await expect(service.updateLogo("teacher-1", png)).rejects.toMatchObject({
      code: "ADMIN_REQUIRED"
    } satisfies Partial<ApplicationError>);

    expect(authorization.isAdministrator).toHaveBeenCalledWith("teacher-1");
    expect(storage.replaceLogo).not.toHaveBeenCalled();
  });

  it("validates image bytes and attributes successful changes", async () => {
    const { service, storage, audit } = makeService();

    await expect(service.updateLogo("admin-1", new Uint8Array([1, 2, 3]))).rejects.toMatchObject({
      code: "INVALID_LOGO",
      kind: "validation"
    });
    expect(storage.replaceLogo).not.toHaveBeenCalled();

    await expect(service.updateLogo("admin-1", png)).resolves.toEqual({
      logoUrl: null,
      bannerUrl: null,
      theme: DEFAULT_SITE_BRANDING_THEME
    });
    expect(storage.replaceLogo).toHaveBeenCalledWith(png, "image/png");
    expect(audit.recordBrandingChange).toHaveBeenCalledWith("admin-1", "site_logo_updated", {
      mimeType: "image/png"
    });
  });

  it("records removals only when a configured logo existed", async () => {
    const { service, storage, audit } = makeService();
    vi.mocked(storage.removeLogo).mockResolvedValue(false);

    await service.removeLogo("admin-1");

    expect(audit.recordBrandingChange).not.toHaveBeenCalled();
  });

  it("validates and audits banners with administrator authorization", async () => {
    const { service, storage, audit } = makeService();

    await expect(service.updateBanner("admin-1", new Uint8Array([1, 2, 3]))).rejects.toMatchObject({
      code: "INVALID_BANNER",
      kind: "validation"
    });
    await expect(service.updateBanner("admin-1", png)).resolves.toMatchObject({
      bannerUrl: null,
      theme: DEFAULT_SITE_BRANDING_THEME
    });

    expect(storage.replaceBanner).toHaveBeenCalledWith(png, "image/png");
    expect(audit.recordBrandingChange).toHaveBeenCalledWith("admin-1", "site_banner_updated", {
      mimeType: "image/png"
    });
  });

  it("rejects inaccessible color combinations and persists accessible themes", async () => {
    const { service, storage, audit } = makeService();

    await expect(
      service.updateTheme("admin-1", { ...DEFAULT_SITE_BRANDING_THEME, text: "#ffffff" })
    ).rejects.toMatchObject({ code: "INVALID_BRANDING_THEME", kind: "validation" });
    expect(storage.replaceTheme).not.toHaveBeenCalled();

    await expect(service.updateTheme("admin-1", DEFAULT_SITE_BRANDING_THEME)).resolves.toMatchObject({
      theme: DEFAULT_SITE_BRANDING_THEME
    });
    expect(storage.replaceTheme).toHaveBeenCalledWith(DEFAULT_SITE_BRANDING_THEME);
    expect(audit.recordBrandingChange).toHaveBeenCalledWith("admin-1", "site_branding_theme_updated", {
      theme: DEFAULT_SITE_BRANDING_THEME
    });
  });
});
