import { ApplicationError } from "../errors";
import type { BrandingAuditPort, BrandingStoragePort } from "../ports/branding-storage";
import type { SiteAuthorizationPort } from "../ports/site-authorization";
import { BrandingPolicyError, validateBrandingImage } from "../../domain/server-administration/branding-policy";
import { DEFAULT_SITE_BRANDING_THEME, parseSiteBrandingTheme, type SiteBrandingResponse } from "@cntxt/shared";

export class BrandingService {
  constructor(
    private readonly storage: BrandingStoragePort,
    private readonly authorization: SiteAuthorizationPort,
    private readonly audit: BrandingAuditPort
  ) {}

  async siteBranding(): Promise<SiteBrandingResponse> {
    const [hasLogo, banner, theme] = await Promise.all([
      this.storage.logoExists(),
      this.storage.readBanner(),
      this.storage.readTheme()
    ]);
    return {
      logoUrl: hasLogo ? "/api/site/branding/logo" : null,
      bannerUrl: banner ? "/api/site/branding/banner" : null,
      theme: theme ?? DEFAULT_SITE_BRANDING_THEME
    };
  }

  readLogo() {
    return this.storage.readLogo();
  }

  readBanner() {
    return this.storage.readBanner();
  }

  async updateLogo(actorUserId: string, content: Uint8Array) {
    await this.requireAdministrator(actorUserId);
    let mimeType: ReturnType<typeof validateBrandingImage>;
    try {
      mimeType = validateBrandingImage(content);
    } catch (error) {
      if (error instanceof BrandingPolicyError) {
        throw new ApplicationError("INVALID_LOGO", error.message, undefined, "validation");
      }
      throw error;
    }
    await this.storage.replaceLogo(content, mimeType);
    await this.audit.recordBrandingChange(actorUserId, "site_logo_updated", { mimeType });
    return this.siteBranding();
  }

  async removeLogo(actorUserId: string) {
    await this.requireAdministrator(actorUserId);
    if (await this.storage.removeLogo()) {
      await this.audit.recordBrandingChange(actorUserId, "site_logo_removed", null);
    }
    return this.siteBranding();
  }

  async updateBanner(actorUserId: string, content: Uint8Array) {
    await this.requireAdministrator(actorUserId);
    let mimeType: ReturnType<typeof validateBrandingImage>;
    try {
      mimeType = validateBrandingImage(content, "banner");
    } catch (error) {
      if (error instanceof BrandingPolicyError) {
        throw new ApplicationError("INVALID_BANNER", error.message, undefined, "validation");
      }
      throw error;
    }
    await this.storage.replaceBanner(content, mimeType);
    await this.audit.recordBrandingChange(actorUserId, "site_banner_updated", { mimeType });
    return this.siteBranding();
  }

  async removeBanner(actorUserId: string) {
    await this.requireAdministrator(actorUserId);
    if (await this.storage.removeBanner()) {
      await this.audit.recordBrandingChange(actorUserId, "site_banner_removed", null);
    }
    return this.siteBranding();
  }

  async updateTheme(actorUserId: string, value: unknown) {
    await this.requireAdministrator(actorUserId);
    const parsed = parseSiteBrandingTheme(value);
    if (!parsed.success) {
      throw new ApplicationError("INVALID_BRANDING_THEME", parsed.errors.join(" "), undefined, "validation");
    }
    await this.storage.replaceTheme(parsed.data);
    await this.audit.recordBrandingChange(actorUserId, "site_branding_theme_updated", { theme: parsed.data });
    return this.siteBranding();
  }

  assertAdministrator(actorUserId: string) {
    return this.requireAdministrator(actorUserId);
  }

  private async requireAdministrator(actorUserId: string): Promise<void> {
    if (!(await this.authorization.isAdministrator(actorUserId))) {
      throw new ApplicationError("ADMIN_REQUIRED", "Se requiere autorización administrativa.");
    }
  }
}
